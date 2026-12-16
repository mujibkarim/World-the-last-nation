// Player actions: working in the national economy, donating, and direct trade contracts.
import type { DB } from '../db.ts';
import { tx } from '../db.ts';
import { config } from '../config.ts';
import {
  GameError, RAW, RESOURCE_CODES, mint, transferMoney, transferGoods, lockMoney, lockGoods, unlockMoney, unlockGoods,
  notify, activity, now, currentTick, getRefPrice,
} from './core.ts';
import { membershipOf } from './government.ts';

/**
 * A work shift produces units of a resource the player's nation is endowed with.
 * The nation keeps a share equal to its tax rate (paid in kind into the national stockpile).
 */
export function work(db: DB, userId: number, resource: string) {
  return tx(db, () => {
    const m = membershipOf(db, userId);
    if (!m) throw new GameError('no_country', 'Join a country first', 403);
    if (!RAW.includes(resource)) throw new GameError('bad_resource', 'You can only work in raw-resource sectors');
    const p = db.prepare('SELECT last_work_at FROM player_profiles WHERE user_id = ?').get(userId) as any;
    const wait = Number(p.last_work_at) + config.workCooldownMs - now();
    if (wait > 0) throw new GameError('cooldown', `Rest for ${Math.ceil(wait / 1000)} s before the next shift`, 429);
    const e = db.prepare('SELECT level FROM country_endowments WHERE country_id = ? AND resource = ?').get(m.country_id, resource) as any;
    const endow = Number(e?.level ?? 0);
    if (endow === 0) throw new GameError('not_endowed', 'Your nation has no deposits of this resource');
    const f = db.prepare('SELECT level FROM production_facilities WHERE country_id = ? AND resource = ?').get(m.country_id, resource) as any;
    const c = db.prepare('SELECT tax_rate, technology FROM countries WHERE id = ?').get(m.country_id) as any;
    const total = Math.round((4 + 4 * endow) * (1 + 0.25 * Number(f.level)) * (0.8 + Number(c.technology) / 250));
    const nationShare = Math.floor(total * Number(c.tax_rate) / 100);
    const mine = total - nationShare;
    const tick = currentTick(db);
    mint(db, { type: 'player', id: userId }, resource, mine, 'work', `user:${userId}`, tick);
    mint(db, { type: 'country', id: m.country_id }, resource, nationShare, 'work_tax', `user:${userId}`, tick);
    const value = total * getRefPrice(db, resource);
    db.prepare('UPDATE player_profiles SET last_work_at = ?, work_count = work_count + 1, contribution = contribution + ? WHERE user_id = ?')
      .run(now(), Math.round(value / 100), userId);
    activity(db, userId, 'work', { resource, produced: total, kept: mine, nation: nationShare });
    return { resource, produced: total, kept: mine, nationShare, nextWorkAt: now() + config.workCooldownMs };
  });
}

export function donate(db: DB, userId: number, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new GameError('bad_input', 'amount must be a positive integer (centi-WCU)');
  return tx(db, () => {
    const m = membershipOf(db, userId);
    if (!m) throw new GameError('no_country', 'Join a country first', 403);
    transferMoney(db, { type: 'player', id: userId }, { type: 'country', id: m.country_id }, amount, 'donation', `user:${userId}`, currentTick(db));
    db.prepare('UPDATE player_profiles SET contribution = contribution + ? WHERE user_id = ?').run(Math.round(amount / 100), userId);
    activity(db, userId, 'donation', { amount });
  });
}

// ---------- trade contracts (player-to-player offers) ----------
const CONTRACT_TTL_MS = 48 * 3_600_000;
function checkAsset(res: string | null) {
  if (res !== null && !RESOURCE_CODES.has(res)) throw new GameError('bad_resource', 'Unknown resource');
}

export function createContract(db: DB, fromUser: number, input: { to: string; giveResource: string | null; giveQty: number; askResource: string | null; askQty: number }) {
  const giveResource = input.giveResource || null, askResource = input.askResource || null;
  const giveQty = Number(input.giveQty), askQty = Number(input.askQty);
  checkAsset(giveResource); checkAsset(askResource);
  if (giveResource === askResource) throw new GameError('bad_input', 'Give and ask must be different assets');
  for (const q of [giveQty, askQty]) if (!Number.isSafeInteger(q) || q <= 0 || q > 1e12) throw new GameError('bad_input', 'Quantities must be positive integers');
  return tx(db, () => {
    const to = db.prepare('SELECT id FROM users WHERE username = ?').get(String(input.to)) as any;
    if (!to) throw new GameError('not_found', 'No such player', 404);
    const toUser = Number(to.id);
    if (toUser === fromUser) throw new GameError('bad_input', 'You cannot trade with yourself');
    const pending = db.prepare("SELECT COUNT(*) AS n FROM trade_contracts WHERE from_user = ? AND status = 'pending'").get(fromUser) as any;
    if (Number(pending.n) >= 20) throw new GameError('too_many', 'At most 20 pending offers');
    const me = { type: 'player' as const, id: fromUser };
    if (giveResource === null) lockMoney(db, me, giveQty); else lockGoods(db, me, giveResource, giveQty);
    const r = db.prepare(`INSERT INTO trade_contracts (from_user, to_user, give_resource, give_qty, ask_resource, ask_qty, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(fromUser, toUser, giveResource, giveQty, askResource, askQty, now(), now() + CONTRACT_TTL_MS);
    const id = Number(r.lastInsertRowid);
    notify(db, toUser, 'trade_offer', { contractId: id });
    activity(db, fromUser, 'offer_created', { contractId: id });
    return { id, toUser };
  });
}

function loadContract(db: DB, id: number) {
  const c = db.prepare('SELECT * FROM trade_contracts WHERE id = ?').get(id) as any;
  if (!c) throw new GameError('not_found', 'Offer not found', 404);
  for (const k of ['id', 'from_user', 'to_user', 'give_qty', 'ask_qty', 'expires_at']) c[k] = Number(c[k]);
  return c;
}
function releaseEscrow(db: DB, c: any) {
  const owner = { type: 'player' as const, id: c.from_user };
  if (c.give_resource === null) unlockMoney(db, owner, c.give_qty); else unlockGoods(db, owner, c.give_resource, c.give_qty);
}

export function respondContract(db: DB, userId: number, id: number, action: 'accept' | 'decline' | 'cancel') {
  return tx(db, () => {
    const c = loadContract(db, id);
    if (c.status !== 'pending') throw new GameError('not_pending', 'Offer is no longer pending');
    if (action === 'cancel') {
      if (c.from_user !== userId) throw new GameError('forbidden', 'Only the sender can cancel', 403);
      releaseEscrow(db, c);
      db.prepare("UPDATE trade_contracts SET status = 'cancelled', resolved_at = ? WHERE id = ?").run(now(), id);
      return { status: 'cancelled', notify: c.to_user };
    }
    if (c.to_user !== userId) throw new GameError('forbidden', 'This offer is not addressed to you', 403);
    // Expired offers are refunded by the next game tick; they can no longer be accepted.
    if (c.expires_at < now()) throw new GameError('expired', 'Offer has expired');
    if (action === 'decline') {
      releaseEscrow(db, c);
      db.prepare("UPDATE trade_contracts SET status = 'declined', resolved_at = ? WHERE id = ?").run(now(), id);
      notify(db, c.from_user, 'trade_declined', { contractId: id });
      return { status: 'declined', notify: c.from_user };
    }
    if (action !== 'accept') throw new GameError('bad_input', 'Unknown action');
    const tick = currentTick(db);
    const sender = { type: 'player' as const, id: c.from_user };
    const receiver = { type: 'player' as const, id: c.to_user };
    const ref = `contract:${id}`;
    // Receiver pays the ask from available assets (throws and rolls back if short).
    if (c.ask_resource === null) transferMoney(db, receiver, sender, c.ask_qty, 'contract', ref, tick);
    else transferGoods(db, receiver, sender, c.ask_resource, c.ask_qty, 'contract', ref, tick);
    // Sender's escrowed side is delivered.
    if (c.give_resource === null) transferMoney(db, sender, receiver, c.give_qty, 'contract', ref, tick, true);
    else transferGoods(db, sender, receiver, c.give_resource, c.give_qty, 'contract', ref, tick, true);
    db.prepare("UPDATE trade_contracts SET status = 'accepted', resolved_at = ? WHERE id = ?").run(now(), id);
    db.prepare('UPDATE player_profiles SET trades_count = trades_count + 1 WHERE user_id IN (?, ?)').run(c.from_user, c.to_user);
    notify(db, c.from_user, 'trade_accepted', { contractId: id });
    activity(db, userId, 'offer_accepted', { contractId: id });
    return { status: 'accepted', notify: c.from_user };
  });
}

export function expireContracts(db: DB): number {
  const rows = db.prepare("SELECT id FROM trade_contracts WHERE status = 'pending' AND expires_at < ?").all(now()) as any[];
  for (const r of rows) {
    const c = loadContract(db, Number(r.id));
    releaseEscrow(db, c);
    db.prepare("UPDATE trade_contracts SET status = 'expired', resolved_at = ? WHERE id = ?").run(now(), c.id);
    notify(db, c.from_user, 'trade_expired', { contractId: c.id });
  }
  return rows.length;
}
