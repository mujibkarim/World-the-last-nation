// Shared definitions and the ledger. Every change of money or goods goes through
// the functions in this file, so each movement is recorded in `transactions`.
import type { DB } from '../db.ts';

export class GameError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export type OwnerType = 'player' | 'country' | 'reserve';
export interface Owner { type: OwnerType; id: number }
export const RESERVE: Owner = { type: 'reserve', id: 0 };

export interface ResourceDef { code: string; category: string; basePrice: number }
// basePrice in centi-WCU per unit
export const RESOURCES: ResourceDef[] = [
  { code: 'oil', category: 'energy', basePrice: 8000 },
  { code: 'gas', category: 'energy', basePrice: 4000 },
  { code: 'wheat', category: 'agriculture', basePrice: 2500 },
  { code: 'rice', category: 'agriculture', basePrice: 3000 },
  { code: 'iron', category: 'minerals', basePrice: 6000 },
  { code: 'copper', category: 'minerals', basePrice: 12000 },
  { code: 'gold', category: 'minerals', basePrice: 90000 },
  { code: 'lithium', category: 'minerals', basePrice: 30000 },
  { code: 'steel', category: 'industry', basePrice: 18000 },
  { code: 'electronics', category: 'industry', basePrice: 70000 },
];
export const RAW = ['oil', 'gas', 'wheat', 'rice', 'iron', 'copper', 'gold', 'lithium'];
export const INDUSTRIAL = ['steel', 'electronics'];
export const RESOURCE_CODES = new Set(RESOURCES.map(r => r.code));

export function now(): number { return Date.now(); }

// ---------- wallets ----------
export function ensureWallet(db: DB, o: Owner, initial = 0): void {
  db.prepare('INSERT OR IGNORE INTO wallets (owner_type, owner_id, balance) VALUES (?, ?, ?)').run(o.type, o.id, initial);
}
export function wallet(db: DB, o: Owner): { balance: number; locked: number } {
  const r = db.prepare('SELECT balance, locked FROM wallets WHERE owner_type = ? AND owner_id = ?').get(o.type, o.id) as any;
  return r ? { balance: Number(r.balance), locked: Number(r.locked) } : { balance: 0, locked: 0 };
}
export function stock(db: DB, o: Owner, res: string): { qty: number; locked: number } {
  const r = db.prepare('SELECT qty, locked FROM inventories WHERE owner_type = ? AND owner_id = ? AND resource = ?').get(o.type, o.id, res) as any;
  return r ? { qty: Number(r.qty), locked: Number(r.locked) } : { qty: 0, locked: 0 };
}

function logTx(db: DB, kind: string, from: Owner | null, to: Owner | null, resource: string | null, amount: number, ref: string | null, tick: number | null) {
  db.prepare(`INSERT INTO transactions (kind, from_type, from_id, to_type, to_id, resource, amount, ref, tick, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(kind, from?.type ?? null, from?.id ?? null, to?.type ?? null, to?.id ?? null, resource, amount, ref, tick, now());
}

function addMoney(db: DB, o: Owner, delta: number) {
  ensureWallet(db, o);
  const r = db.prepare('UPDATE wallets SET balance = balance + ? WHERE owner_type = ? AND owner_id = ? AND balance + ? >= 0').run(delta, o.type, o.id, delta);
  if (r.changes !== 1) throw new GameError('insufficient_funds', 'Not enough WCU available');
}
function addGoods(db: DB, o: Owner, res: string, delta: number) {
  db.prepare('INSERT OR IGNORE INTO inventories (owner_type, owner_id, resource, qty) VALUES (?, ?, ?, 0)').run(o.type, o.id, res);
  const r = db.prepare('UPDATE inventories SET qty = qty + ? WHERE owner_type = ? AND owner_id = ? AND resource = ? AND qty + ? >= 0').run(delta, o.type, o.id, res, delta);
  if (r.changes !== 1) throw new GameError('insufficient_goods', `Not enough ${res} available`);
}

/** Money: available = balance - locked. Moves only available funds unless fromLocked. */
export function transferMoney(db: DB, from: Owner, to: Owner, amount: number, kind: string, ref: string | null = null, tick: number | null = null, fromLocked = false) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  const w = wallet(db, from);
  if (fromLocked) {
    if (w.locked < amount) throw new GameError('ledger', 'Locked funds mismatch', 500);
    db.prepare('UPDATE wallets SET locked = locked - ? WHERE owner_type = ? AND owner_id = ?').run(amount, from.type, from.id);
  } else if (w.balance - w.locked < amount) {
    throw new GameError('insufficient_funds', 'Not enough WCU available');
  }
  addMoney(db, from, -amount);
  addMoney(db, to, amount);
  logTx(db, kind, from, to, null, amount, ref, tick);
}
export function transferGoods(db: DB, from: Owner, to: Owner, res: string, qty: number, kind: string, ref: string | null = null, tick: number | null = null, fromLocked = false) {
  if (!Number.isSafeInteger(qty) || qty <= 0) return;
  const s = stock(db, from, res);
  if (fromLocked) {
    if (s.locked < qty) throw new GameError('ledger', 'Locked goods mismatch', 500);
    db.prepare('UPDATE inventories SET locked = locked - ? WHERE owner_type = ? AND owner_id = ? AND resource = ?').run(qty, from.type, from.id, res);
  } else if (s.qty - s.locked < qty) {
    throw new GameError('insufficient_goods', `Not enough ${res} available`);
  }
  addGoods(db, from, res, -qty);
  addGoods(db, to, res, qty);
  logTx(db, kind, from, to, res, qty, ref, tick);
}

/** Creates money or goods (production, tax revenue). Always logged. */
export function mint(db: DB, to: Owner, res: string | null, amount: number, kind: string, ref: string | null = null, tick: number | null = null) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  if (res === null) addMoney(db, to, amount); else addGoods(db, to, res, amount);
  logTx(db, kind, null, to, res, amount, ref, tick);
}
/** Destroys money or goods (consumption, upkeep). Always logged. */
export function burn(db: DB, from: Owner, res: string | null, amount: number, kind: string, ref: string | null = null, tick: number | null = null) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  if (res === null) {
    const w = wallet(db, from);
    if (w.balance - w.locked < amount) throw new GameError('insufficient_funds', 'Not enough WCU available');
    addMoney(db, from, -amount);
  } else {
    const s = stock(db, from, res);
    if (s.qty - s.locked < amount) throw new GameError('insufficient_goods', `Not enough ${res}`);
    addGoods(db, from, res, -amount);
  }
  logTx(db, kind, from, null, res, amount, ref, tick);
}

export function lockMoney(db: DB, o: Owner, amount: number) {
  const r = db.prepare('UPDATE wallets SET locked = locked + ? WHERE owner_type = ? AND owner_id = ? AND balance - locked >= ?').run(amount, o.type, o.id, amount);
  if (r.changes !== 1) throw new GameError('insufficient_funds', 'Not enough WCU available');
}
export function unlockMoney(db: DB, o: Owner, amount: number) {
  if (amount <= 0) return;
  const r = db.prepare('UPDATE wallets SET locked = locked - ? WHERE owner_type = ? AND owner_id = ? AND locked >= ?').run(amount, o.type, o.id, amount);
  if (r.changes !== 1) throw new GameError('ledger', 'Unlock mismatch', 500);
}
export function lockGoods(db: DB, o: Owner, res: string, qty: number) {
  const r = db.prepare('UPDATE inventories SET locked = locked + ? WHERE owner_type = ? AND owner_id = ? AND resource = ? AND qty - locked >= ?').run(qty, o.type, o.id, res, qty);
  if (r.changes !== 1) throw new GameError('insufficient_goods', `Not enough ${res} available`);
}
export function unlockGoods(db: DB, o: Owner, res: string, qty: number) {
  if (qty <= 0) return;
  const r = db.prepare('UPDATE inventories SET locked = locked - ? WHERE owner_type = ? AND owner_id = ? AND resource = ? AND locked >= ?').run(qty, o.type, o.id, res, qty);
  if (r.changes !== 1) throw new GameError('ledger', 'Unlock mismatch', 500);
}

export function getRefPrice(db: DB, res: string): number {
  const r = db.prepare('SELECT ref_price FROM resources WHERE code = ?').get(res) as any;
  return Number(r?.ref_price ?? 0);
}

export function currentTick(db: DB): number {
  const r = db.prepare('SELECT MAX(tick_no) AS t FROM ticks').get() as any;
  return Number(r?.t ?? 0);
}

export function notify(db: DB, userId: number, kind: string, data: object) {
  db.prepare('INSERT INTO notifications (user_id, kind, data, created_at) VALUES (?, ?, ?, ?)').run(userId, kind, JSON.stringify(data), now());
}
export function activity(db: DB, userId: number, kind: string, data: object) {
  db.prepare('INSERT INTO activity_log (user_id, kind, data, created_at) VALUES (?, ?, ?, ?)').run(userId, kind, JSON.stringify(data), now());
}
export function audit(db: DB, actorId: number | null, action: string, data: object, ip: string | null = null) {
  db.prepare('INSERT INTO audit_logs (actor_id, action, data, ip, created_at) VALUES (?, ?, ?, ?, ?)').run(actorId, action, JSON.stringify(data), ip, now());
}

/** Deterministic PRNG (mulberry32) so a tick replays identically from the same state. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
