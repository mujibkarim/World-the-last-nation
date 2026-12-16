import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, user, give, checkInvariants, countryId } from './helpers.ts';
import { placeOrder, cancelOrder, reserveQuotes } from '../src/engine/market.ts';
import { wallet, stock, rng } from '../src/engine/core.ts';
import { appointMinister } from '../src/engine/government.ts';

const P = (id: number) => ({ type: 'player' as const, id });
const ref = (db: any, r: string) => Number(db.prepare('SELECT ref_price FROM resources WHERE code = ?').get(r).ref_price);

test('player orders match each other at the resting price, with fee and sales tax', () => {
  const db = freshDb();
  const a = user(db, 'alice', 'DE'), b = user(db, 'bob', 'FR');
  give(db, a, 'iron', 100);
  give(db, b, null, 1_000_000);
  const p = ref(db, 'iron');
  const { bid } = reserveQuotes(p);
  // Sell above the reserve bid so the reserve does not take it; buy crosses it.
  const s = placeOrder(db, a, { actAs: 'player', resource: 'iron', side: 'sell', price: p, qty: 40 });
  assert.equal(s.events.length, 0);
  assert.ok(p > bid);
  const bBefore = wallet(db, P(b)).balance;
  const r = placeOrder(db, b, { actAs: 'player', resource: 'iron', side: 'buy', price: p + 50, qty: 30 });
  assert.equal(r.events.length, 1);
  assert.equal((r.events[0] as any).price, p, 'executes at resting price');
  const gross = p * 30, fee = Math.floor(gross / 100);
  assert.equal(bBefore - wallet(db, P(b)).balance, gross + fee);
  assert.equal(wallet(db, P(b)).locked, 0, 'buy order fully filled → escrow released');
  assert.equal(stock(db, P(b), 'iron').qty, 30);
  const taxRate = Number((db.prepare("SELECT tax_rate FROM countries WHERE iso2 = 'DE'").get() as any).tax_rate);
  assert.equal(wallet(db, P(a)).balance, 50_000 + gross - Math.floor(gross * taxRate / 400));
  assert.equal(stock(db, P(a), 'iron').locked, 10, 'remaining 10 still escrowed');
  assert.deepEqual(checkInvariants(db), []);
});

test('price-time priority: best price first, then oldest', () => {
  const db = freshDb();
  const s1 = user(db, 'seller1', 'DE'), s2 = user(db, 'seller2', 'DE'), s3 = user(db, 'seller3', 'DE'), b = user(db, 'buyer', 'FR');
  for (const s of [s1, s2, s3]) give(db, s, 'copper', 10);
  give(db, b, null, 1_000_000);
  const p = ref(db, 'copper');
  const o1 = placeOrder(db, s1, { actAs: 'player', resource: 'copper', side: 'sell', price: p + 20, qty: 5 }).orderId;
  const o2 = placeOrder(db, s2, { actAs: 'player', resource: 'copper', side: 'sell', price: p + 10, qty: 5 }).orderId;
  const o3 = placeOrder(db, s3, { actAs: 'player', resource: 'copper', side: 'sell', price: p + 10, qty: 5 }).orderId;
  placeOrder(db, b, { actAs: 'player', resource: 'copper', side: 'buy', price: p + 20, qty: 7 });
  const st = (id: number) => (db.prepare('SELECT filled FROM market_orders WHERE id = ?').get(id) as any).filled;
  assert.equal(Number(st(o2)), 5); assert.equal(Number(st(o3)), 2); assert.equal(Number(st(o1)), 0);
  assert.deepEqual(checkInvariants(db), []);
});

test('the World Reserve fills orders that cross its quotes', () => {
  const db = freshDb();
  const a = user(db, 'trader', 'BR');
  const p = ref(db, 'wheat');
  const { ask, bid } = reserveQuotes(p);
  const r = placeOrder(db, a, { actAs: 'player', resource: 'wheat', side: 'buy', price: ask, qty: 5 });
  assert.equal(r.events.length, 1);
  assert.equal(stock(db, P(a), 'wheat').qty, 5);
  const s = placeOrder(db, a, { actAs: 'player', resource: 'wheat', side: 'sell', price: bid, qty: 5 });
  assert.equal(s.events.length, 1);
  assert.equal(stock(db, P(a), 'wheat').qty, 0);
  assert.ok(wallet(db, P(a)).balance < 50_000, 'round trip through the spread costs money');
  assert.deepEqual(checkInvariants(db), []);
});

test('cancel refunds escrow exactly; cannot cancel twice or someone else\'s order', () => {
  const db = freshDb();
  const a = user(db, 'canceller', 'JP'), x = user(db, 'intruder', 'JP');
  give(db, a, null, 1_000_000);
  const p = ref(db, 'gold');
  const before = wallet(db, P(a));
  const { orderId } = placeOrder(db, a, { actAs: 'player', resource: 'gold', side: 'buy', price: Math.floor(p * 0.6), qty: 1 });
  assert.ok(wallet(db, P(a)).locked > 0);
  assert.throws(() => cancelOrder(db, x, orderId), /Not your order/);
  cancelOrder(db, a, orderId);
  assert.deepEqual(wallet(db, P(a)), before);
  assert.throws(() => cancelOrder(db, a, orderId), /not open/);
  assert.deepEqual(checkInvariants(db), []);
});

test('validation: price band, unknown resource, insufficient funds, no country, too many orders', () => {
  const db = freshDb();
  const a = user(db, 'validator', 'KE');
  const lone = user(db, 'stateless');
  const p = ref(db, 'oil');
  assert.throws(() => placeOrder(db, a, { actAs: 'player', resource: 'oil', side: 'buy', price: p * 3, qty: 1 }), /Price must be between/);
  assert.throws(() => placeOrder(db, a, { actAs: 'player', resource: 'unobtainium', side: 'buy', price: 1, qty: 1 }), /Unknown resource/);
  assert.throws(() => placeOrder(db, a, { actAs: 'player', resource: 'oil', side: 'buy', price: p, qty: 10000 }), /Not enough WCU/);
  assert.throws(() => placeOrder(db, a, { actAs: 'player', resource: 'oil', side: 'sell', price: p, qty: 1 }), /Not enough oil/);
  assert.throws(() => placeOrder(db, lone, { actAs: 'player', resource: 'oil', side: 'buy', price: p, qty: 1 }), /Join a country/);
  assert.throws(() => placeOrder(db, a, { actAs: 'player', resource: 'oil', side: 'buy', price: 1.5 as any, qty: 1 }), /positive integer/);
  give(db, a, null, 200_000);
  for (let i = 0; i < 20; i++) placeOrder(db, a, { actAs: 'player', resource: 'oil', side: 'buy', price: Math.ceil(p * 0.5), qty: 1 });
  assert.throws(() => placeOrder(db, a, { actAs: 'player', resource: 'oil', side: 'buy', price: Math.ceil(p * 0.5), qty: 1 }), /At most 20/);
  assert.deepEqual(checkInvariants(db), []);
});

test('only the President or Minister of Economy can trade for the nation, and not with themselves', () => {
  const db = freshDb();
  const pres = user(db, 'pres', 'NO'), cit = user(db, 'citizen', 'NO'), econ = user(db, 'econ', 'NO');
  assert.throws(() => placeOrder(db, cit, { actAs: 'country', resource: 'oil', side: 'sell', price: ref(db, 'oil'), qty: 1 }), /Only the President/);
  appointMinister(db, pres, 'minister_economy', 'econ');
  const nation = { type: 'country' as const, id: countryId(db, 'NO') };
  const oil = stock(db, nation, 'oil').qty;
  assert.ok(oil > 5);
  const p = ref(db, 'oil');
  // President offers national oil at a low price, then tries to buy it personally: must not match.
  placeOrder(db, pres, { actAs: 'country', resource: 'oil', side: 'sell', price: Math.ceil(p * 0.96), qty: 5 });
  const r = placeOrder(db, pres, { actAs: 'player', resource: 'oil', side: 'buy', price: Math.ceil(p * 0.97), qty: 5 });
  assert.equal(r.events.length, 0, 'self-dealing blocked');
  // Another citizen can buy it.
  const r2 = placeOrder(db, cit, { actAs: 'player', resource: 'oil', side: 'buy', price: Math.ceil(p * 0.97), qty: 5 });
  assert.equal(r2.events.length, 1);
  assert.ok(placeOrder(db, econ, { actAs: 'country', resource: 'oil', side: 'sell', price: p, qty: 1 }).orderId > 0);
  assert.deepEqual(checkInvariants(db), []);
});

test('stress: thousands of random orders and cancels never create or destroy money or goods', () => {
  const db = freshDb();
  const isos = ['US', 'CN', 'DE', 'AF', 'TV', 'BR', 'NG', 'IN'];
  const users = isos.flatMap((iso, i) => [user(db, 'p' + i + 'a', iso), user(db, 'p' + i + 'b', iso)]);
  const res = ['oil', 'wheat', 'iron', 'gold'];
  for (const u of users) { give(db, u, null, 10_000_000); for (const r of res) give(db, u, r, 200); }
  const rand = rng(42);
  let ok = 0, rejected = 0;
  const open: number[] = [];
  for (let i = 0; i < 3000; i++) {
    const u = users[Math.floor(rand() * users.length)];
    const r = res[Math.floor(rand() * res.length)];
    const p = ref(db, r);
    try {
      if (rand() < 0.15 && open.length) {
        cancelOrder(db, u, open[Math.floor(rand() * open.length)]);
      } else {
        const side = rand() < 0.5 ? 'buy' : 'sell';
        const price = Math.round(p * (0.9 + rand() * 0.2));
        const { orderId } = placeOrder(db, u, { actAs: 'player', resource: r, side, price, qty: 1 + Math.floor(rand() * 20) });
        open.push(orderId);
      }
      ok++;
    } catch { rejected++; }
  }
  // Rejections are expected (open-order cap, cancelling another player's order); fills must happen.
  const fills = Number((db.prepare('SELECT COUNT(*) AS n FROM market_trades').get() as any).n);
  assert.ok(ok > 800 && fills > 300, `operations ${ok}, rejected ${rejected}, fills ${fills}`);
  assert.deepEqual(checkInvariants(db), []);
  const neg = db.prepare('SELECT COUNT(*) AS n FROM wallets WHERE balance < 0 OR locked < 0').get() as any;
  assert.equal(Number(neg.n), 0);
});
