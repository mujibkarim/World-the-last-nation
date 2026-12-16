// Accounts, password hashing (scrypt), sessions and rate limiting.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import type { DB } from './db.ts';
import { tx } from './db.ts';
import { config } from './config.ts';
import { GameError, ensureWallet, mint, audit, now } from './engine/core.ts';

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const [alg, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const got = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, SCRYPT);
  return timingSafeEqual(got, expected);
}
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const USERNAME = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const LANGS = new Set(['en', 'de', 'fa', 'prs']);

export function register(db: DB, input: { username: string; email: string; password: string; language?: string }, ip: string) {
  const username = String(input.username ?? '').trim();
  const email = String(input.email ?? '').trim().toLowerCase();
  const password = String(input.password ?? '');
  const language = LANGS.has(String(input.language)) ? String(input.language) : 'en';
  if (!USERNAME.test(username)) throw new GameError('bad_username', 'Username: 3–20 letters, digits or _');
  if (!EMAIL.test(email) || email.length > 254) throw new GameError('bad_email', 'Enter a valid email address');
  if (password.length < 8 || password.length > 200) throw new GameError('weak_password', 'Password must be at least 8 characters');
  if (password.toLowerCase().includes(username.toLowerCase())) throw new GameError('weak_password', 'Password must not contain your username');
  return tx(db, () => {
    // Duplicate-account guard: limit new accounts per IP per day.
    const recent = db.prepare('SELECT COUNT(*) AS n FROM users WHERE created_ip = ? AND created_at > ?').get(ip, now() - 86_400_000) as any;
    if (Number(recent.n) >= config.maxAccountsPerIpPerDay) throw new GameError('too_many_accounts', 'Too many accounts created from this network today', 429);
    if (db.prepare('SELECT 1 FROM users WHERE username = ? OR email = ?').get(username, email)) {
      throw new GameError('taken', 'Username or email is already registered', 409);
    }
    const r = db.prepare('INSERT INTO users (username, email, password_hash, created_ip, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(username, email, hashPassword(password), ip, now());
    const id = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO player_profiles (user_id, display_name, language) VALUES (?, ?, ?)').run(id, username, language);
    ensureWallet(db, { type: 'player', id });
    mint(db, { type: 'player', id }, null, config.startingWallet, 'starting_grant');
    audit(db, id, 'register', {}, ip);
    return { id, username };
  });
}

export function login(db: DB, input: { login: string; password: string }, ip: string): { token: string; userId: number } {
  const loginName = String(input.login ?? '').trim();
  const u = db.prepare('SELECT id, password_hash, is_banned FROM users WHERE username = ? OR email = ?').get(loginName, loginName.toLowerCase()) as any;
  // Always run a hash to keep timing similar whether or not the user exists.
  const ok = u ? verifyPassword(String(input.password ?? ''), u.password_hash) : (verifyPassword('x', 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '=='), false);
  if (!u || !ok) { audit(db, null, 'login_failed', { login: loginName.slice(0, 64) }, ip); throw new GameError('bad_login', 'Wrong username or password', 401); }
  if (Number(u.is_banned)) throw new GameError('banned', 'This account is suspended', 403);
  const token = randomBytes(32).toString('base64url');
  const userId = Number(u.id);
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(sha256(token), userId, now(), now() + config.sessionDays * 86_400_000);
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now(), userId);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  audit(db, userId, 'login', {}, ip);
  return { token, userId };
}

export function logout(db: DB, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function userFromToken(db: DB, token: string | undefined): number | null {
  if (!token || token.length > 100) return null;
  const s = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(sha256(token)) as any;
  if (!s || Number(s.expires_at) < now()) return null;
  return Number(s.user_id);
}

/** Fixed-window rate limiter kept in memory (per process). */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>();
  private limit: number;
  private windowMs: number;
  constructor(limit: number, windowMs: number) { this.limit = limit; this.windowMs = windowMs; }
  check(key: string): boolean {
    const t = now();
    let e = this.hits.get(key);
    if (!e || e.reset < t) { e = { count: 0, reset: t + this.windowMs }; this.hits.set(key, e); }
    e.count++;
    if (this.hits.size > 50_000) for (const [k, v] of this.hits) if (v.reset < t) this.hits.delete(k);
    return e.count <= this.limit;
  }
}
