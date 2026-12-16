// Starts the real HTTP + WebSocket server on a random port and plays through the core loop.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { freshDb } from './helpers.ts';
import { createApp } from '../src/server.ts';

let base = '', app: ReturnType<typeof createApp>;
before(async () => {
  app = createApp(freshDb());
  await new Promise<void>(r => app.server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(() => app.close());

async function call(method: string, path: string, body?: unknown, cookie?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, res };
}
const cookieOf = (res: Response) => String(res.headers.get('set-cookie')).split(';')[0];

test('public endpoints, static files and security headers', async () => {
  const w = await call('GET', '/api/world');
  assert.equal(w.status, 200);
  assert.equal(w.data.countries.length, 195);
  assert.equal(w.data.resources.length, 10);
  const html = await fetch(base + '/');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-security-policy')!, /default-src 'self'/);
  assert.equal(html.headers.get('x-frame-options'), 'DENY');
  const trav = await fetch(base + '/../src/config.ts');
  assert.notEqual(trav.status, 200);
  assert.equal((await call('GET', '/api/countries/DE')).data.iso2, 'DE');
  assert.equal((await call('GET', '/api/countries/ZZ')).status, 404);
  assert.equal((await call('GET', '/api/session')).data.user, null);
});

test('auth required, JSON required for writes (CSRF defence), rate limits', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('POST', '/api/work', { resource: 'oil' })).status, 401);
  const form = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'login=a&password=b' });
  assert.equal(form.status, 415);
  const bad = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(bad.status, 400);
});

test('core loop over HTTP: register → join → work → sell → rankings, plus live WebSocket updates', async () => {
  const reg = await call('POST', '/api/auth/register', { username: 'apiplayer', email: 'api@test.local', password: 'very-secret-1' });
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  const cookie = cookieOf(reg.res);
  assert.match(String(reg.res.headers.get('set-cookie')), /HttpOnly; SameSite=Strict/);

  // WebSocket: rejected without a session, accepted with one.
  await assert.rejects(new Promise((res, rej) => { const ws = new WebSocket(base.replace('http', 'ws') + '/ws'); ws.on('open', res); ws.on('error', rej); }));
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { Cookie: cookie } });
  const messages: any[] = [];
  await new Promise<void>((res, rej) => { ws.on('message', (m) => { messages.push(JSON.parse(String(m))); res(); }); ws.on('error', rej); });
  assert.equal(messages[0].type, 'hello');

  const join = await call('POST', '/api/me/country', { iso2: 'qa' }, cookie);
  assert.equal(join.status, 200);
  assert.equal(join.data.role, 'president');
  const me = await call('GET', '/api/me', undefined, cookie);
  assert.equal(me.data.country.iso2, 'QA');
  assert.equal(me.data.wallet.balance, 50_000);

  const w = await call('POST', '/api/work', { resource: 'oil' }, cookie);
  assert.equal(w.status, 200, JSON.stringify(w.data));
  const again = await call('POST', '/api/work', { resource: 'oil' }, cookie);
  assert.equal(again.status, 429);

  // Client tries to cheat with a fake balance field: ignored, server decides.
  const book = await call('GET', '/api/market/oil');
  const sell = await call('POST', '/api/orders', { actAs: 'player', resource: 'oil', side: 'sell', price: book.data.reserve.bid, qty: w.data.kept, balance: 99999999 }, cookie);
  assert.equal(sell.status, 200, JSON.stringify(sell.data));
  assert.equal(sell.data.fills.length, 1);
  await new Promise(r => setTimeout(r, 50));
  assert.ok(messages.some(m => m.type === 'trade' && m.resource === 'oil'), 'trade broadcast received');

  const nation = await call('POST', '/api/orders', { actAs: 'country', resource: 'gas', side: 'sell', price: book.data.reserve.bid, qty: 1 }, cookie);
  assert.equal(nation.status, 200, 'president may trade for the nation');

  const chat = await call('POST', '/api/chat', { channel: 'country', body: 'Hello <b>nation</b>' }, cookie);
  assert.equal(chat.status, 200);
  const log = await call('GET', '/api/chat?channel=country', undefined, cookie);
  assert.equal(log.data.at(-1).body, 'Hello <b>nation</b>', 'stored as text; the client escapes on display');

  const rk = await call('GET', '/api/rankings?category=strongest_economy');
  assert.equal(rk.data.rows.length, 195);

  const prof = await call('PATCH', '/api/me', { language: 'prs', displayName: 'Mujeeb', avatar: 'olive' }, cookie);
  assert.equal(prof.status, 200);
  assert.equal((await call('PATCH', '/api/me', { language: 'xx' }, cookie)).status, 400);
  assert.equal((await call('GET', '/api/me', undefined, cookie)).data.language, 'prs');

  // Server-pushed tick events reach connected players.
  app.broadcast({ type: 'tick', tick: 99 });
  await new Promise(r => setTimeout(r, 50));
  assert.ok(messages.some(m => m.type === 'tick'));

  const out = await call('POST', '/api/auth/logout', {}, cookie);
  assert.equal(out.status, 200);
  assert.equal((await call('GET', '/api/me', undefined, cookie)).status, 401);
  ws.close();
});
