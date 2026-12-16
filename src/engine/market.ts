// Global marketplace: limit-order book per resource with price-time priority.
// The World Reserve (an NPC market maker) always quotes a bid and an ask around the
// reference price, so the market has liquidity even with few players online.
import type { DB } from '../db.ts';
import { tx } from '../db.ts';
import { config } from '../config.ts';
import {
  GameError, type Owner, RESERVE, RESOURCE_CODES, stock, wallet, lockMoney, lockGoods, unlockMoney, unlockGoods,
  transferMoney, transferGoods, currentTick, notify, activity, now,
} from './core.ts';
import { roleOf, membershipOf } from './government.ts';

export const RESERVE_SPREAD_BPS = 500; // reserve buys at ref -5%, sells at ref +5%

export interface Resource { code: string; ref_price: number; last_price: number; base_price: number }
export function getResource(db: DB, code: string): Resource {
  const r = db.prepare('SELECT code, ref_price, last_price, base_price FROM resources WHERE code = ?').get(code) as any;
  if (!r) throw new GameError('bad_resource', 'Unknown resource');
  return { code: r.code, ref_price: Number(r.ref_price), last_price: Number(r.last_price), base_price: Number(r.base_price) };
}
export function reserveQuotes(ref: number) {
  return {
    bid: Math.floor(ref * (10000 - RESERVE_SPREAD_BPS) / 10000),
    ask: Math.ceil(ref * (10000 + RESERVE_SPREAD_BPS) / 10000),
  };
}
export function feeFor(gross: number): number { return Math.floor(gross * config.marketFeeBps / 10000); }

export interface OrderInput { actAs: 'player' | 'country'; resource: string; side: 'buy' | 'sell'; price: number; qty: number }
export interface MarketEvent { type: string; [k: string]: unknown }

function countryOfOwner(db: DB, o: Owner): number | null {
  if (o.type === 'country') return o.id;
  if (o.type === 'player') return membershipOf(db, o.id)?.country_id ?? null;
  return null;
}

/** Resolves who the order is for and checks the user is allowed to act for them. */
export function resolveActor(db: DB, userId: number, actAs: string): Owner {
  const m = membershipOf(db, userId);
  if (!m) throw new GameError('no_country', 'Join a country before trading', 403);
  if (actAs === 'player') return { type: 'player', id: userId };
  if (actAs === 'country') {
    const role = roleOf(db, userId);
    if (role !== 'president' && role !== 'minister_economy') {
      throw new GameError('forbidden', 'Only the President or the Minister of Economy can trade for the nation', 403);
    }
    return { type: 'country', id: m.country_id };
  }
  throw new GameError('bad_input', 'actAs must be player or country');
}

export function placeOrder(db: DB, userId: number, input: OrderInput): { orderId: number; events: MarketEvent[] } {
  const { resource, side } = input;
  const price = Number(input.price), qty = Number(input.qty);
  if (!RESOURCE_CODES.has(resource)) throw new GameError('bad_resource', 'Unknown resource');
  if (side !== 'buy' && side !== 'sell') throw new GameError('bad_input', 'side must be buy or sell');
  if (!Number.isSafeInteger(price) || price <= 0) throw new GameError('bad_input', 'price must be a positive integer (centi-WCU)');
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100_000) throw new GameError('bad_input', 'qty must be 1..100000');
  return tx(db, () => {
    const owner = resolveActor(db, userId, input.actAs);
    const res = getResource(db, resource);
    // Anti-manipulation: orders must stay within a band around the reference price.
    if (price < Math.floor(res.ref_price * 0.5) || price > Math.ceil(res.ref_price * 2)) {
      throw new GameError('price_band', `Price must be between ${Math.floor(res.ref_price * 0.5)} and ${Math.ceil(res.ref_price * 2)}`);
    }
    const open = db.prepare("SELECT COUNT(*) AS n FROM market_orders WHERE owner_type = ? AND owner_id = ? AND status = 'open'").get(owner.type, owner.id) as any;
    if (Number(open.n) >= config.maxOpenOrders) throw new GameError('too_many_orders', `At most ${config.maxOpenOrders} open orders`);

    let escrow = 0;
    if (side === 'buy') {
      const gross = price * qty;
      escrow = gross + Math.ceil(gross * config.marketFeeBps / 10000);
      lockMoney(db, owner, escrow);
    } else {
      lockGoods(db, owner, resource, qty);
    }
    const r = db.prepare(`INSERT INTO market_orders (owner_type, owner_id, placed_by, resource, side, price, qty, escrow, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(owner.type, owner.id, userId, resource, side, price, qty, escrow, now());
    const orderId = Number(r.lastInsertRowid);
    activity(db, userId, 'order_placed', { orderId, resource, side, price, qty, actAs: input.actAs });
    const events = matchOrder(db, orderId);
    return { orderId, events };
  });
}

interface OrderRow { id: number; owner_type: 'player' | 'country'; owner_id: number; placed_by: number; resource: string; side: string; price: number; qty: number; filled: number; escrow: number; status: string }
function loadOrder(db: DB, id: number): OrderRow {
  const o = db.prepare('SELECT * FROM market_orders WHERE id = ?').get(id) as any;
  if (!o) throw new GameError('not_found', 'Order not found', 404);
  for (const k of ['id', 'owner_id', 'placed_by', 'price', 'qty', 'filled', 'escrow']) o[k] = Number(o[k]);
  return o;
}

function matchOrder(db: DB, orderId: number): MarketEvent[] {
  const events: MarketEvent[] = [];
  let o = loadOrder(db, orderId);
  // 1) Player and national orders on the book, best price first, then oldest first.
  // Officials may not trade national goods with themselves (self-dealing guard).
  const selfDeal = o.owner_type === 'country'
    ? "AND NOT (owner_type = 'player' AND owner_id = ?)"
    : "AND NOT (owner_type = 'country' AND placed_by = ?)";
  const selfArgs = [o.owner_type === 'country' ? o.placed_by : o.owner_id];
  while (o.qty - o.filled > 0) {
    const opp = o.side === 'buy'
      ? db.prepare(`SELECT id FROM market_orders WHERE resource = ? AND side = 'sell' AND status = 'open' AND price <= ?
          AND NOT (owner_type = ? AND owner_id = ?) ${selfDeal} ORDER BY price ASC, id ASC LIMIT 1`).get(o.resource, o.price, o.owner_type, o.owner_id, ...selfArgs) as any
      : db.prepare(`SELECT id FROM market_orders WHERE resource = ? AND side = 'buy' AND status = 'open' AND price >= ?
          AND NOT (owner_type = ? AND owner_id = ?) ${selfDeal} ORDER BY price DESC, id ASC LIMIT 1`).get(o.resource, o.price, o.owner_type, o.owner_id, ...selfArgs) as any;
    if (!opp) break;
    const rest = loadOrder(db, Number(opp.id));
    const q = Math.min(o.qty - o.filled, rest.qty - rest.filled);
    const buy = o.side === 'buy' ? o : rest;
    const sell = o.side === 'sell' ? o : rest;
    events.push(execute(db, buy, sell, rest.price, q));
    o = loadOrder(db, orderId);
  }
  // 2) World Reserve liquidity.
  const remaining = o.qty - o.filled;
  if (remaining > 0) {
    const res = getResource(db, o.resource);
    const { bid, ask } = reserveQuotes(res.ref_price);
    if (o.side === 'buy' && o.price >= ask) {
      const avail = stock(db, RESERVE, o.resource).qty;
      const q = Math.min(remaining, avail);
      if (q > 0) events.push(execute(db, o, null, ask, q));
    } else if (o.side === 'sell' && o.price <= bid) {
      const funds = wallet(db, RESERVE).balance;
      const q = Math.min(remaining, Math.floor(funds / bid));
      if (q > 0) events.push(execute(db, null, o, bid, q));
    }
  }
  return events;
}

/** Settles one fill. A null side means the World Reserve is the counterparty. */
function execute(db: DB, buy: OrderRow | null, sell: OrderRow | null, price: number, qty: number): MarketEvent {
  const tick = currentTick(db);
  const gross = price * qty;
  const buyer: Owner = buy ? { type: buy.owner_type, id: buy.owner_id } : RESERVE;
  const seller: Owner = sell ? { type: sell.owner_type, id: sell.owner_id } : RESERVE;
  const resource = (buy ?? sell)!.resource;
  const ref = `fill:${buy?.id ?? 'R'}:${sell?.id ?? 'R'}`;
  let fee = 0;

  if (buy) {
    fee = feeFor(gross);
    if (buy.escrow < gross + fee) throw new GameError('ledger', 'Escrow underflow', 500);
    transferMoney(db, buyer, seller, gross, 'market_payment', ref, tick, true);
    if (fee > 0) transferMoney(db, buyer, RESERVE, fee, 'market_fee', ref, tick, true);
    db.prepare('UPDATE market_orders SET escrow = escrow - ? WHERE id = ?').run(gross + fee, buy.id);
  } else {
    transferMoney(db, RESERVE, seller, gross, 'market_payment', ref, tick);
  }
  if (sell) transferGoods(db, seller, buyer, resource, qty, 'market_delivery', ref, tick, true);
  else transferGoods(db, RESERVE, buyer, resource, qty, 'market_delivery', ref, tick);

  // Sales tax: a player seller pays a quarter of their nation's tax rate to the national treasury.
  const sellerCountry = countryOfOwner(db, seller);
  const buyerCountry = countryOfOwner(db, buyer);
  if (seller.type === 'player' && sellerCountry) {
    const c = db.prepare('SELECT tax_rate FROM countries WHERE id = ?').get(sellerCountry) as any;
    const tax = Math.floor(gross * Number(c.tax_rate) / 400);
    if (tax > 0) transferMoney(db, seller, { type: 'country', id: sellerCountry }, tax, 'sales_tax', ref, tick);
  }

  for (const o of [buy, sell]) {
    if (!o) continue;
    db.prepare("UPDATE market_orders SET filled = filled + ?, status = CASE WHEN filled + ? >= qty THEN 'filled' ELSE status END WHERE id = ?").run(qty, qty, o.id);
    const after = loadOrder(db, o.id);
    if (after.status === 'filled' && after.side === 'buy' && after.escrow > 0) {
      unlockMoney(db, { type: after.owner_type, id: after.owner_id }, after.escrow);
      db.prepare('UPDATE market_orders SET escrow = 0 WHERE id = ?').run(o.id);
    }
    db.prepare('UPDATE player_profiles SET trades_count = trades_count + 1 WHERE user_id = ?').run(o.placed_by);
    notify(db, o.placed_by, 'order_fill', { orderId: o.id, resource, side: o.side, qty, price });
  }
  db.prepare(`INSERT INTO market_trades (resource, price, qty, buyer_type, buyer_id, seller_type, seller_id, buyer_country, seller_country, tick, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(resource, price, qty, buyer.type, buyer.id, seller.type, seller.id, buyerCountry, sellerCountry, tick, now());
  if (buy && sell) db.prepare('UPDATE resources SET last_price = ? WHERE code = ?').run(price, resource);
  return { type: 'trade', resource, price, qty, fee, buyer: buyer.type, seller: seller.type };
}

export function cancelOrder(db: DB, userId: number, orderId: number): void {
  tx(db, () => {
    const o = loadOrder(db, orderId);
    if (o.status !== 'open') throw new GameError('not_open', 'Order is not open');
    if (o.owner_type === 'player' && o.owner_id !== userId) throw new GameError('forbidden', 'Not your order', 403);
    if (o.owner_type === 'country') resolveActor(db, userId, 'country'); // must still hold an economic role
    if (o.owner_type === 'country' && membershipOf(db, userId)?.country_id !== o.owner_id) throw new GameError('forbidden', 'Not your nation', 403);
    const owner: Owner = { type: o.owner_type, id: o.owner_id };
    if (o.side === 'buy') unlockMoney(db, owner, o.escrow);
    else unlockGoods(db, owner, o.resource, o.qty - o.filled);
    db.prepare("UPDATE market_orders SET status = 'cancelled', escrow = 0 WHERE id = ?").run(orderId);
    activity(db, userId, 'order_cancelled', { orderId });
  });
}

export function orderBook(db: DB, resource: string) {
  if (!RESOURCE_CODES.has(resource)) throw new GameError('bad_resource', 'Unknown resource');
  const res = getResource(db, resource);
  const bids = db.prepare(`SELECT price, SUM(qty - filled) AS qty, COUNT(*) AS orders FROM market_orders
    WHERE resource = ? AND side = 'buy' AND status = 'open' GROUP BY price ORDER BY price DESC LIMIT 15`).all(resource);
  const asks = db.prepare(`SELECT price, SUM(qty - filled) AS qty, COUNT(*) AS orders FROM market_orders
    WHERE resource = ? AND side = 'sell' AND status = 'open' GROUP BY price ORDER BY price ASC LIMIT 15`).all(resource);
  const trades = db.prepare('SELECT price, qty, buyer_type, seller_type, created_at FROM market_trades WHERE resource = ? ORDER BY id DESC LIMIT 20').all(resource);
  return {
    resource: res, reserve: { ...reserveQuotes(res.ref_price), stock: stock(db, RESERVE, resource).qty },
    bids, asks, trades,
  };
}
