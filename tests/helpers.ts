import { openDb, type DB } from '../src/db.ts';
import { seed } from '../src/seed/seed.ts';
import { register } from '../src/auth.ts';
import { joinCountry } from '../src/engine/government.ts';
import { mint } from '../src/engine/core.ts';
import { processTick } from '../src/engine/economy.ts';

let ipCounter = 1;
export function freshDb(withTick = true): DB {
  const db = openDb(':memory:');
  seed(db);
  if (withTick) processTick(db);
  return db;
}

export function user(db: DB, name: string, iso2?: string): number {
  const { id } = register(db, { username: name, email: `${name}@test.local`, password: 'correct-horse-9' }, `10.0.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`);
  if (iso2) joinCountry(db, id, iso2);
  return id;
}

export function give(db: DB, userId: number, res: string | null, amount: number) {
  mint(db, { type: 'player', id: userId }, res, amount, 'test_grant');
}

export function countryId(db: DB, iso2: string): number {
  return Number((db.prepare('SELECT id FROM countries WHERE iso2 = ?').get(iso2) as any).id);
}

/**
 * Ledger invariants. Holdings must equal everything ever minted minus everything burned,
 * and every locked amount must be backed by an open order or a pending contract.
 */
export function checkInvariants(db: DB) {
  const q = (sql: string, ...a: any[]) => Number((db.prepare(sql).get(...a) as any).v ?? 0);
  const problems: string[] = [];
  const held = q('SELECT COALESCE(SUM(balance),0) AS v FROM wallets');
  const minted = q('SELECT COALESCE(SUM(amount),0) AS v FROM transactions WHERE resource IS NULL AND from_type IS NULL');
  const burned = q('SELECT COALESCE(SUM(amount),0) AS v FROM transactions WHERE resource IS NULL AND to_type IS NULL');
  if (held !== minted - burned) problems.push(`money: held ${held} != minted ${minted} - burned ${burned}`);
  for (const r of db.prepare('SELECT code FROM resources').all() as any[]) {
    const h = q('SELECT COALESCE(SUM(qty),0) AS v FROM inventories WHERE resource = ?', r.code);
    const m = q('SELECT COALESCE(SUM(amount),0) AS v FROM transactions WHERE resource = ? AND from_type IS NULL', r.code);
    const b = q('SELECT COALESCE(SUM(amount),0) AS v FROM transactions WHERE resource = ? AND to_type IS NULL', r.code);
    if (h !== m - b) problems.push(`${r.code}: held ${h} != minted ${m} - burned ${b}`);
  }
  for (const w of db.prepare('SELECT owner_type, owner_id, balance, locked FROM wallets').all() as any[]) {
    const esc = q("SELECT COALESCE(SUM(escrow),0) AS v FROM market_orders WHERE owner_type = ? AND owner_id = ? AND status = 'open'", w.owner_type, w.owner_id);
    const con = w.owner_type === 'player' ? q("SELECT COALESCE(SUM(give_qty),0) AS v FROM trade_contracts WHERE from_user = ? AND status = 'pending' AND give_resource IS NULL", w.owner_id) : 0;
    if (Number(w.locked) !== esc + con) problems.push(`locked money ${w.owner_type}:${w.owner_id} ${w.locked} != ${esc + con}`);
    if (Number(w.locked) > Number(w.balance)) problems.push(`over-locked ${w.owner_type}:${w.owner_id}`);
  }
  for (const i of db.prepare('SELECT owner_type, owner_id, resource, qty, locked FROM inventories').all() as any[]) {
    const ord = q("SELECT COALESCE(SUM(qty - filled),0) AS v FROM market_orders WHERE owner_type = ? AND owner_id = ? AND resource = ? AND side = 'sell' AND status = 'open'", i.owner_type, i.owner_id, i.resource);
    const con = i.owner_type === 'player' ? q("SELECT COALESCE(SUM(give_qty),0) AS v FROM trade_contracts WHERE from_user = ? AND status = 'pending' AND give_resource = ?", i.owner_id, i.resource) : 0;
    if (Number(i.locked) !== ord + con) problems.push(`locked ${i.resource} ${i.owner_type}:${i.owner_id} ${i.locked} != ${ord + con}`);
  }
  const negOrders = q("SELECT COUNT(*) AS v FROM market_orders WHERE filled > qty OR escrow < 0");
  if (negOrders) problems.push('orders overfilled');
  return problems;
}
