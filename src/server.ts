// HTTP + WebSocket server. Modular monolith: routes call engine modules; all game
// rules and calculations run here, never in the browser.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config.ts';
import { openDb, getState, setState, type DB } from './db.ts';
import { seed } from './seed/seed.ts';
import { register, login, logout, userFromToken, RateLimiter } from './auth.ts';
import { GameError, RESOURCES, RAW, wallet, stock, currentTick, now } from './engine/core.ts';
import { membershipOf, roleOf, joinCountry, appointMinister, resignRole, setTaxRate, ROLES, type Role } from './engine/government.ts';
import { placeOrder, cancelOrder, orderBook, reserveQuotes } from './engine/market.ts';
import { work, donate, createContract, respondContract } from './engine/player.ts';
import { quote, createProject, contribute, cancelProject, listProjects, projectKinds } from './engine/projects.ts';
import { processTick } from './engine/economy.ts';
import { latestRankings, CATEGORIES } from './engine/ranking.ts';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, '..', 'public');
const COOKIE = 'wtln_session';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://cdn.jsdelivr.net; connect-src 'self' ws: wss: https://cdn.jsdelivr.net; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

type Ctx = { req: IncomingMessage; res: ServerResponse; url: URL; ip: string; userId: number | null; token?: string; params: string[]; body: any };
type Handler = (c: Ctx) => unknown | Promise<unknown>;

export function createApp(db: DB) {
  const routes: { method: string; re: RegExp; auth: boolean; h: Handler }[] = [];
  const route = (method: string, path: string, auth: boolean, h: Handler) =>
    routes.push({ method, re: new RegExp('^' + path.replace(/:[a-z]+/g, '([^/]+)') + '$'), auth, h });

  const authLimiter = new RateLimiter(10, 60_000);
  const writeLimiter = new RateLimiter(60, 60_000);
  const chatLimiter = new RateLimiter(8, 30_000);

  // ---------- realtime ----------
  const sockets = new Map<WebSocket, { userId: number }>();
  function broadcast(msg: object, filter?: (userId: number) => boolean) {
    const data = JSON.stringify(msg);
    for (const [ws, info] of sockets) if (ws.readyState === WebSocket.OPEN && (!filter || filter(info.userId))) ws.send(data);
  }
  const toCountry = (countryId: number) => (uid: number) => membershipOf(db, uid)?.country_id === countryId;
  const toUser = (userId: number) => (uid: number) => uid === userId;
  const pingUser = (userId: number) => broadcast({ type: 'notify' }, toUser(userId));

  // ---------- helpers ----------
  const needUser = (c: Ctx) => c.userId as number;
  const int = (v: unknown, name: string) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n)) throw new GameError('bad_input', `${name} must be an integer`);
    return n;
  };
  function publicCountry(row: any) {
    return {
      id: Number(row.id), iso2: row.iso2, numeric: row.iso_numeric, name: row.name, capital: row.capital, continent: row.continent,
      populationM: row.population_m, lat: row.lat, lon: row.lon, devTier: row.dev_tier,
    };
  }

  // ---------- public routes ----------
  route('GET', '/api/health', false, () => ({ ok: true, tick: currentTick(db), time: now() }));

  route('GET', '/api/world', false, () => {
    const members: Record<number, number> = {};
    for (const r of db.prepare('SELECT country_id, COUNT(*) AS n FROM country_members GROUP BY country_id').all() as any[]) members[Number(r.country_id)] = Number(r.n);
    const rk = latestRankings(db);
    const rankBy: Record<number, any> = {};
    for (const r of rk.rows as any[]) rankBy[Number(r.country_id)] = { rank: Number(r.rank), wpi: r.wpi };
    const endow: Record<number, Record<string, number>> = {};
    for (const e of db.prepare('SELECT country_id, resource, level FROM country_endowments WHERE level > 0').all() as any[]) {
      (endow[Number(e.country_id)] ??= {})[e.resource] = Number(e.level);
    }
    const countries = (db.prepare('SELECT * FROM countries ORDER BY name').all() as any[]).map(c => ({
      ...publicCountry(c), members: members[Number(c.id)] ?? 0, rank: rankBy[Number(c.id)]?.rank ?? null, wpi: rankBy[Number(c.id)]?.wpi ?? null,
      stability: c.stability, endowment: endow[Number(c.id)] ?? {},
    }));
    const resources = (db.prepare('SELECT * FROM resources').all() as any[]).map(r => ({
      code: r.code, category: r.category, basePrice: Number(r.base_price), refPrice: Number(r.ref_price), lastPrice: Number(r.last_price),
      ...reserveQuotes(Number(r.ref_price)),
    }));
    const players = Number((db.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n);
    return { tick: currentTick(db), nextTickAt: Number(getState(db, 'next_tick_at', '0')), tickMs: config.tickMs, countries, resources, players, online: sockets.size };
  });

  route('GET', '/api/countries/:iso', false, (c) => {
    const row = db.prepare('SELECT * FROM countries WHERE iso2 = ?').get(c.params[0].toUpperCase()) as any;
    if (!row) throw new GameError('not_found', 'Unknown country', 404);
    const id = Number(row.id);
    const o = { type: 'country' as const, id };
    const inv = Object.fromEntries(RESOURCES.map(r => [r.code, stock(db, o, r.code).qty]));
    const endow = Object.fromEntries((db.prepare('SELECT resource, level FROM country_endowments WHERE country_id = ?').all(id) as any[]).map(r => [r.resource, Number(r.level)]));
    const fac = Object.fromEntries((db.prepare('SELECT resource, level FROM production_facilities WHERE country_id = ?').all(id) as any[]).map(r => [r.resource, Number(r.level)]));
    const gov = db.prepare('SELECT g.role, u.username FROM government_roles g JOIN users u ON u.id = g.user_id WHERE g.country_id = ?').all(id);
    const members = Number((db.prepare('SELECT COUNT(*) AS n FROM country_members WHERE country_id = ?').get(id) as any).n);
    const top = db.prepare(`SELECT u.username, p.contribution FROM country_members m JOIN users u ON u.id = m.user_id
      JOIN player_profiles p ON p.user_id = m.user_id WHERE m.country_id = ? ORDER BY p.contribution DESC LIMIT 10`).all(id);
    const history = db.prepare('SELECT tick, treasury, gdp_tick, stability, members FROM country_stats WHERE country_id = ? ORDER BY tick DESC LIMIT 48').all(id);
    const rank = db.prepare('SELECT * FROM rankings WHERE country_id = ? ORDER BY tick DESC LIMIT 1').get(id);
    return {
      ...publicCountry(row), scale: row.scale, taxRate: Number(row.tax_rate),
      indices: { technology: row.technology, education: row.education, healthcare: row.healthcare, infrastructure: row.infrastructure, stability: row.stability },
      gdpTick: Number(row.gdp_tick), treasury: wallet(db, o), stockpile: inv, endowment: endow, facilities: fac,
      government: gov, members, topCitizens: top, history: history.reverse(), ranking: rank ?? null, projects: listProjects(db, id),
    };
  });

  route('GET', '/api/market/:res', false, (c) => orderBook(db, c.params[0]));
  route('GET', '/api/rankings', false, (c) => latestRankings(db, c.url.searchParams.get('category') ?? 'world_champion'));
  route('GET', '/api/rankings/categories', false, () => Object.keys(CATEGORIES));
  route('GET', '/api/projects/kinds', false, () => projectKinds());

  route('GET', '/api/players/:name', false, (c) => {
    const u = db.prepare(`SELECT u.id, u.username, u.created_at, p.display_name, p.avatar, p.bio, p.contribution, p.trades_count, p.work_count
      FROM users u JOIN player_profiles p ON p.user_id = u.id WHERE u.username = ?`).get(c.params[0]) as any;
    if (!u) throw new GameError('not_found', 'No such player', 404);
    const m = membershipOf(db, Number(u.id));
    const country = m ? db.prepare('SELECT iso2, name FROM countries WHERE id = ?').get(m.country_id) : null;
    const { id, ...pub } = u;
    return { ...pub, country, role: roleOf(db, Number(id)) };
  });

  // ---------- auth ----------
  route('POST', '/api/auth/register', false, (c) => {
    if (!authLimiter.check('reg:' + c.ip)) throw new GameError('rate_limited', 'Too many attempts, wait a minute', 429);
    const u = register(db, c.body, c.ip);
    const { token } = login(db, { login: u.username, password: c.body.password }, c.ip);
    setCookie(c.res, token);
    return { ok: true, username: u.username };
  });
  route('POST', '/api/auth/login', false, (c) => {
    if (!authLimiter.check('login:' + c.ip)) throw new GameError('rate_limited', 'Too many attempts, wait a minute', 429);
    const { token } = login(db, c.body, c.ip);
    setCookie(c.res, token);
    return { ok: true };
  });
  route('POST', '/api/auth/logout', false, (c) => {
    if (c.token) logout(db, c.token);
    c.res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${config.secureCookies ? '; Secure' : ''}`);
    return { ok: true };
  });

  // ---------- me ----------
  const meHandler = (c: Ctx) => {
    const id = needUser(c);
    const u = db.prepare(`SELECT u.username, u.email, u.created_at, p.* FROM users u JOIN player_profiles p ON p.user_id = u.id WHERE u.id = ?`).get(id) as any;
    const m = membershipOf(db, id);
    const country = m ? db.prepare('SELECT iso2, name FROM countries WHERE id = ?').get(m.country_id) as any : null;
    const me = { type: 'player' as const, id };
    const unread = Number((db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(id) as any).n);
    return {
      username: u.username, email: u.email, createdAt: u.created_at, displayName: u.display_name, avatar: u.avatar, bio: u.bio, language: u.language,
      stats: { contribution: Number(u.contribution), trades: Number(u.trades_count), shifts: Number(u.work_count) },
      wallet: wallet(db, me), inventory: Object.fromEntries(RESOURCES.map(r => [r.code, stock(db, me, r.code)])),
      country, role: roleOf(db, id), joinedAt: m?.joined_at ?? null,
      nextWorkAt: Number(u.last_work_at) + config.workCooldownMs,
      nextCountryChangeAt: m ? Number(u.last_country_change_at) + config.countryChangeCooldownMs : 0,
      unread,
    };
  };
  route('GET', '/api/me', true, meHandler);
  // Same as /api/me but returns { user: null } for visitors instead of 401.
  route('GET', '/api/session', false, (c) => ({ user: c.userId ? meHandler(c) : null }));
  route('PATCH', '/api/me', true, (c) => {
    const b = c.body;
    const set: string[] = [], vals: unknown[] = [];
    if (b.displayName !== undefined) {
      const v = String(b.displayName).trim();
      if (v.length < 2 || v.length > 30) throw new GameError('bad_input', 'Display name: 2–30 characters');
      set.push('display_name = ?'); vals.push(v);
    }
    if (b.avatar !== undefined) {
      if (!['globe', 'eagle', 'olive', 'star', 'anchor', 'atom', 'wheat', 'gear'].includes(b.avatar)) throw new GameError('bad_input', 'Unknown avatar');
      set.push('avatar = ?'); vals.push(b.avatar);
    }
    if (b.language !== undefined) {
      if (!['en', 'de', 'fa', 'prs'].includes(b.language)) throw new GameError('bad_input', 'Unknown language');
      set.push('language = ?'); vals.push(b.language);
    }
    if (b.bio !== undefined) {
      const v = String(b.bio);
      if (v.length > 280) throw new GameError('bad_input', 'Bio: max 280 characters');
      set.push('bio = ?'); vals.push(v);
    }
    if (set.length) db.prepare(`UPDATE player_profiles SET ${set.join(', ')} WHERE user_id = ?`).run(...(vals as any[]), needUser(c));
    return { ok: true };
  });
  route('POST', '/api/me/country', true, (c) => {
    const r = joinCountry(db, needUser(c), String(c.body.iso2 ?? ''), c.ip);
    broadcast({ type: 'members', countryId: r.countryId });
    return r;
  });
  route('GET', '/api/notifications', true, (c) =>
    (db.prepare('SELECT id, kind, data, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(needUser(c)) as any[])
      .map(n => ({ ...n, data: JSON.parse(n.data) })));
  route('POST', '/api/notifications/read', true, (c) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(needUser(c));
    return { ok: true };
  });
  route('GET', '/api/activity', true, (c) =>
    (db.prepare('SELECT kind, data, created_at FROM activity_log WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(needUser(c)) as any[])
      .map(n => ({ ...n, data: JSON.parse(n.data) })));

  // ---------- economy ----------
  route('POST', '/api/work', true, (c) => work(db, needUser(c), String(c.body.resource)));
  route('POST', '/api/donate', true, (c) => { donate(db, needUser(c), int(c.body.amount, 'amount')); return { ok: true }; });

  route('GET', '/api/orders', true, (c) => {
    const id = needUser(c);
    const m = membershipOf(db, id);
    const role = roleOf(db, id);
    const mine = db.prepare("SELECT * FROM market_orders WHERE owner_type = 'player' AND owner_id = ? AND (status = 'open' OR created_at > ?) ORDER BY id DESC LIMIT 50").all(id, now() - 86_400_000);
    const national = m && (role === 'president' || role === 'minister_economy')
      ? db.prepare("SELECT * FROM market_orders WHERE owner_type = 'country' AND owner_id = ? AND (status = 'open' OR created_at > ?) ORDER BY id DESC LIMIT 50").all(m.country_id, now() - 86_400_000)
      : [];
    return { mine, national };
  });
  route('POST', '/api/orders', true, (c) => {
    const r = placeOrder(db, needUser(c), c.body);
    for (const e of r.events) broadcast(e);
    // Notify counterparties of fills.
    const affected = db.prepare("SELECT DISTINCT placed_by FROM market_orders WHERE resource = ? AND placed_by != ?").all(String(c.body.resource), needUser(c)) as any[];
    if (r.events.length) for (const a of affected) pingUser(Number(a.placed_by));
    return { orderId: r.orderId, fills: r.events };
  });
  route('DELETE', '/api/orders/:id', true, (c) => { cancelOrder(db, needUser(c), int(c.params[0], 'id')); return { ok: true }; });

  route('GET', '/api/contracts', true, (c) => db.prepare(`SELECT t.*, a.username AS from_name, b.username AS to_name FROM trade_contracts t
      JOIN users a ON a.id = t.from_user JOIN users b ON b.id = t.to_user
      WHERE (t.from_user = ? OR t.to_user = ?) ORDER BY t.id DESC LIMIT 50`).all(needUser(c), needUser(c)));
  route('POST', '/api/contracts', true, (c) => {
    const r = createContract(db, needUser(c), c.body);
    pingUser(r.toUser);
    return { id: r.id };
  });
  route('POST', '/api/contracts/:id/:action', true, (c) => {
    const action = c.params[1] as 'accept' | 'decline' | 'cancel';
    if (!['accept', 'decline', 'cancel'].includes(action)) throw new GameError('not_found', 'Unknown action', 404);
    const r = respondContract(db, needUser(c), int(c.params[0], 'id'), action);
    pingUser(r.notify);
    return { status: r.status };
  });

  // ---------- government & development ----------
  route('POST', '/api/gov/tax', true, (c) => { setTaxRate(db, needUser(c), int(c.body.rate, 'rate')); return { ok: true }; });
  route('POST', '/api/gov/appoint', true, (c) => {
    const role = String(c.body.role) as Role;
    if (!ROLES.includes(role)) throw new GameError('bad_input', 'Unknown role');
    appointMinister(db, needUser(c), role, c.body.username ? String(c.body.username) : null);
    return { ok: true };
  });
  route('POST', '/api/gov/resign', true, (c) => { resignRole(db, needUser(c)); return { ok: true }; });
  route('GET', '/api/projects/quote', true, (c) => {
    const m = membershipOf(db, needUser(c));
    if (!m) throw new GameError('no_country', 'Join a country first', 403);
    return quote(db, m.country_id, String(c.url.searchParams.get('kind')));
  });
  route('POST', '/api/projects', true, (c) => createProject(db, needUser(c), String(c.body.kind)));
  route('POST', '/api/projects/:id/contribute', true, (c) =>
    contribute(db, needUser(c), int(c.params[0], 'id'), c.body.money ?? 0, c.body.steel ?? 0, c.body.source === 'treasury' ? 'treasury' : 'player'));
  route('POST', '/api/projects/:id/cancel', true, (c) => { cancelProject(db, needUser(c), int(c.params[0], 'id')); return { ok: true }; });

  // ---------- chat ----------
  function channelFor(userId: number, ch: string): string {
    if (ch === 'global') return 'global';
    if (ch === 'country') {
      const m = membershipOf(db, userId);
      if (!m) throw new GameError('no_country', 'Join a country to use national chat', 403);
      return `country:${m.country_id}`;
    }
    throw new GameError('bad_input', 'channel must be global or country');
  }
  route('GET', '/api/chat', true, (c) => {
    const ch = channelFor(needUser(c), c.url.searchParams.get('channel') ?? 'global');
    return (db.prepare(`SELECT m.id, m.body, m.created_at, u.username FROM chat_messages m JOIN users u ON u.id = m.user_id
      WHERE m.channel = ? ORDER BY m.id DESC LIMIT 60`).all(ch) as any[]).reverse();
  });
  route('POST', '/api/chat', true, (c) => {
    const uid = needUser(c);
    if (!chatLimiter.check(String(uid))) throw new GameError('rate_limited', 'Slow down a little', 429);
    const ch = channelFor(uid, String(c.body.channel ?? 'global'));
    const body = String(c.body.body ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
    if (body.length < 1 || body.length > 500) throw new GameError('bad_input', 'Message: 1–500 characters');
    const r = db.prepare('INSERT INTO chat_messages (channel, user_id, body, created_at) VALUES (?, ?, ?, ?)').run(ch, uid, body, now());
    const username = (db.prepare('SELECT username FROM users WHERE id = ?').get(uid) as any).username;
    const msg = { type: 'chat', channel: ch === 'global' ? 'global' : 'country', message: { id: Number(r.lastInsertRowid), body, username, created_at: now() } };
    broadcast(msg, ch === 'global' ? undefined : toCountry(Number(ch.split(':')[1])));
    return { ok: true };
  });

  // ---------- HTTP plumbing ----------
  function setCookie(res: ServerResponse, token: string) {
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${config.sessionDays * 86400}${config.secureCookies ? '; Secure' : ''}`);
  }
  function readCookie(req: IncomingMessage): string | undefined {
    const h = req.headers.cookie;
    if (!h) return undefined;
    for (const part of h.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return v.join('=');
    }
  }
  function clientIp(req: IncomingMessage): string {
    if (config.trustProxy) {
      const xf = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
      if (xf) return xf;
    }
    return req.socket.remoteAddress ?? 'unknown';
  }
  function send(res: ServerResponse, status: number, body: unknown) {
    const data = JSON.stringify(body, (_, v) => typeof v === 'bigint' ? Number(v) : v);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    res.end(data);
  }
  async function readBody(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const ch of req) {
      size += (ch as Buffer).length;
      if (size > 16_384) throw new GameError('too_large', 'Request body too large', 413);
      chunks.push(ch as Buffer);
    }
    if (!size) return {};
    try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); return v && typeof v === 'object' ? v : {}; }
    catch { throw new GameError('bad_json', 'Invalid JSON'); }
  }
  async function serveStatic(res: ServerResponse, pathname: string) {
    let p = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p === '/' || !extname(p)) p = '/index.html';
    const file = join(PUBLIC, p);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
    try {
      const s = await stat(file);
      if (!s.isFile()) throw new Error('not file');
      const data = await readFile(file);
      res.writeHead(200, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': p.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache',
        ...SECURITY_HEADERS,
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
      res.end('Not found');
    }
  }

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) { await serveStatic(res, url.pathname); return; }
    const method = req.method ?? 'GET';
    const ip = clientIp(req);
    try {
      const r = routes.find(x => x.method === method && x.re.test(url.pathname));
      if (!r) throw new GameError('not_found', 'No such endpoint', 404);
      const params = (url.pathname.match(r.re) ?? []).slice(1).map(decodeURIComponent);
      let body: any = {};
      if (method !== 'GET') {
        // CSRF defence: state-changing requests must be JSON (cannot be sent by a plain HTML form).
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new GameError('bad_content_type', 'Content-Type must be application/json', 415);
        body = await readBody(req);
      }
      const token = readCookie(req);
      const userId = userFromToken(db, token);
      if (r.auth && !userId) throw new GameError('unauthorized', 'Please log in', 401);
      if (method !== 'GET' && userId && !writeLimiter.check(String(userId))) throw new GameError('rate_limited', 'Too many actions, slow down', 429);
      const out = await r.h({ req, res, url, ip, userId, token, params, body });
      send(res, 200, out ?? { ok: true });
    } catch (e: any) {
      if (e instanceof GameError) send(res, e.status, { error: e.code, message: e.message });
      else if (String(e?.message ?? '').includes('UNIQUE constraint')) send(res, 409, { error: 'conflict', message: 'Conflicts with existing data' });
      else { console.error(e); send(res, 500, { error: 'internal', message: 'Internal server error' }); }
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const userId = userFromToken(db, readCookie(req));
    if (url.pathname !== '/ws' || !userId) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(ws, { userId });
      ws.on('close', () => sockets.delete(ws));
      ws.on('message', () => { /* the client only listens; actions go through the REST API */ });
      ws.send(JSON.stringify({ type: 'hello', tick: currentTick(db) }));
    });
  });

  // ---------- scheduler ----------
  let timer: NodeJS.Timeout | null = null;
  function runDueTick() {
    const next = Number(getState(db, 'next_tick_at', '0'));
    if (next === 0) { setState(db, 'next_tick_at', String(now() + config.tickMs)); return; }
    if (now() < next) return;
    const r = processTick(db);
    // If the server was down for a long time, do not replay every missed tick at once.
    const behind = now() - next > config.tickMs * 3;
    setState(db, 'next_tick_at', String(behind ? now() + config.tickMs : next + config.tickMs));
    const prices = Object.fromEntries((db.prepare('SELECT code, ref_price FROM resources').all() as any[]).map(x => [x.code, Number(x.ref_price)]));
    broadcast({ type: 'tick', tick: r.tick, prices, nextTickAt: Number(getState(db, 'next_tick_at', '0')) });
  }
  function startScheduler() {
    if (timer) return;
    runDueTick();
    timer = setInterval(() => { try { runDueTick(); } catch (e) { console.error('tick failed', e); } }, Math.min(5000, config.tickMs / 4));
  }
  function close() {
    if (timer) clearInterval(timer);
    for (const ws of sockets.keys()) ws.terminate();
    wss.close();
    return new Promise<void>(r => server.close(() => r()));
  }
  return { server, startScheduler, runDueTick, close, broadcast };
}

// ---------- entry point ----------
if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const db = openDb(config.dbPath);
  const s = seed(db);
  if (currentTick(db) === 0) processTick(db); // first tick gives every nation statistics and a ranking
  const app = createApp(db);
  if (!config.disableScheduler) app.startScheduler();
  app.server.listen(config.port, config.host, () => {
    console.log(`WORLD: THE LAST NATION — ${s.countries} countries loaded`);
    console.log(`Listening on http://localhost:${config.port}  (tick every ${config.tickMs / 1000}s)`);
  });
  const stop = () => { app.close().then(() => { db.close(); process.exit(0); }); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

export { RAW };
