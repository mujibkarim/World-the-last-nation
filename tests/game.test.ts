import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, user, give, checkInvariants, countryId } from './helpers.ts';
import { loadCountrySeeds } from '../src/seed/seed.ts';
import { processTick } from '../src/engine/economy.ts';
import { latestRankings } from '../src/engine/ranking.ts';
import { joinCountry, appointMinister, resignRole, setTaxRate, roleOf } from '../src/engine/government.ts';
import { work, donate, createContract, respondContract, expireContracts } from '../src/engine/player.ts';
import { createProject, contribute, quote } from '../src/engine/projects.ts';
import { wallet, stock } from '../src/engine/core.ts';
import { register, login, userFromToken, hashPassword, verifyPassword } from '../src/auth.ts';
import { openDb } from '../src/db.ts';
import { seed } from '../src/seed/seed.ts';

const P = (id: number) => ({ type: 'player' as const, id });

// ---------- seed data ----------
test('seed: 195 countries with unique ISO codes, coordinates and at least two resources each', () => {
  const cs = loadCountrySeeds();
  assert.equal(cs.length, 195);
  assert.equal(new Set(cs.map(c => c.iso2)).size, 195);
  assert.equal(new Set(cs.map(c => c.numeric)).size, 195);
  for (const c of cs) {
    assert.ok(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180, c.iso2);
    assert.ok(Object.values(c.endowment).filter(v => v > 0).length >= 2, c.iso2 + ' endowment');
    assert.ok(c.devTier >= 1 && c.devTier <= 5);
  }
  const db = freshDb(false);
  assert.equal(Number((db.prepare('SELECT COUNT(*) AS n FROM countries').get() as any).n), 195);
  seed(db); // idempotent
  assert.equal(Number((db.prepare('SELECT COUNT(*) AS n FROM countries').get() as any).n), 195);
  assert.deepEqual(checkInvariants(db), []);
});

// ---------- auth ----------
test('auth: scrypt hashing, validation, duplicate prevention, sessions', () => {
  const h = hashPassword('secret-pass-1');
  assert.ok(h.startsWith('scrypt$'));
  assert.ok(verifyPassword('secret-pass-1', h));
  assert.ok(!verifyPassword('secret-pass-2', h));
  const db = freshDb(false);
  assert.throws(() => register(db, { username: 'a', email: 'a@b.cd', password: 'longenough1' }, '1.1.1.1'), /Username/);
  assert.throws(() => register(db, { username: 'valid_name', email: 'nope', password: 'longenough1' }, '1.1.1.1'), /email/);
  assert.throws(() => register(db, { username: 'valid_name', email: 'a@b.cd', password: 'short' }, '1.1.1.1'), /at least 8/);
  register(db, { username: 'Valid_Name', email: 'a@b.cd', password: 'longenough1' }, '1.1.1.1');
  assert.throws(() => register(db, { username: 'valid_name', email: 'x@b.cd', password: 'longenough1' }, '1.1.1.2'), /already registered/);
  assert.throws(() => login(db, { login: 'valid_name', password: 'wrong-password' }, '1.1.1.1'), /Wrong username/);
  const { token, userId } = login(db, { login: 'A@B.CD', password: 'longenough1' }, '1.1.1.1');
  assert.equal(userFromToken(db, token), userId);
  assert.equal(userFromToken(db, token + 'x'), null);
  const stored = db.prepare('SELECT token_hash FROM sessions').get() as any;
  assert.notEqual(stored.token_hash, token, 'only a hash of the session token is stored');
  // Per-IP account limit (duplicate-account guard).
  register(db, { username: 'second', email: 's@b.cd', password: 'longenough1' }, '1.1.1.1');
  register(db, { username: 'third', email: 't@b.cd', password: 'longenough1' }, '1.1.1.1');
  assert.throws(() => register(db, { username: 'fourth', email: 'f@b.cd', password: 'longenough1' }, '1.1.1.1'), /Too many accounts/);
});

// ---------- government ----------
test('government: first citizen is interim president; roles are enforced; resignation hands over', () => {
  const db = freshDb();
  const a = user(db, 'founder', 'UY'), b = user(db, 'second', 'UY'), c = user(db, 'third', 'UY');
  assert.equal(roleOf(db, a), 'president');
  assert.equal(roleOf(db, b), null);
  assert.throws(() => appointMinister(db, b, 'minister_economy', 'third'), /Requires role/);
  assert.throws(() => setTaxRate(db, b, 30), /Requires role/);
  appointMinister(db, a, 'minister_economy', 'third');
  assert.equal(roleOf(db, c), 'minister_economy');
  setTaxRate(db, c, 30);
  assert.throws(() => setTaxRate(db, c, 90), /5–40/);
  assert.throws(() => appointMinister(db, a, 'minister_development', 'third'), /already holds/);
  resignRole(db, a);
  assert.equal(roleOf(db, b), 'president', 'longest-serving citizen without a role becomes president');
});

test('government: changing country has a cooldown and drops roles', () => {
  const db = freshDb();
  const a = user(db, 'mover', 'PE');
  assert.equal(roleOf(db, a), 'president');
  assert.throws(() => joinCountry(db, a, 'CL'), /change country again/);
  db.prepare('UPDATE player_profiles SET last_country_change_at = 0 WHERE user_id = ?').run(a);
  joinCountry(db, a, 'CL');
  assert.equal(roleOf(db, a), 'president', 'founder of Chile now');
  const pe = Number((db.prepare("SELECT COUNT(*) AS n FROM government_roles WHERE country_id = ?").get(countryId(db, 'PE')) as any).n);
  assert.equal(pe, 0, 'Peru has no citizens left, so no government');
  assert.throws(() => joinCountry(db, a, 'XX'), /Unknown country/);
});

// ---------- work & donations ----------
test('work: produces endowed resources, pays the nation its share, respects cooldown', () => {
  const db = freshDb();
  const a = user(db, 'miner', 'SA');
  assert.throws(() => work(db, a, 'rice'), /no deposits/);
  const nation = { type: 'country' as const, id: countryId(db, 'SA') };
  const before = stock(db, nation, 'oil').qty;
  const r = work(db, a, 'oil');
  assert.ok(r.produced > 0 && r.kept > 0 && r.nationShare > 0);
  assert.equal(r.kept + r.nationShare, r.produced);
  assert.equal(stock(db, P(a), 'oil').qty, r.kept);
  assert.equal(stock(db, nation, 'oil').qty - before, r.nationShare);
  assert.throws(() => work(db, a, 'oil'), /Rest for/);
  donate(db, a, 10_000);
  assert.equal(wallet(db, P(a)).balance, 40_000);
  assert.throws(() => donate(db, a, 10_000_000), /Not enough WCU/);
  assert.deepEqual(checkInvariants(db), []);
});

// ---------- contracts ----------
test('trade contracts: escrow, atomic swap, decline refund, no double acceptance', () => {
  const db = freshDb();
  const a = user(db, 'offerer', 'IT'), b = user(db, 'taker', 'ES'), c = user(db, 'other', 'ES');
  give(db, a, 'gold', 5);
  const { id } = createContract(db, a, { to: 'taker', giveResource: 'gold', giveQty: 3, askResource: null, askQty: 20_000 });
  assert.equal(stock(db, P(a), 'gold').locked, 3);
  assert.throws(() => respondContract(db, c, id, 'accept'), /not addressed to you/);
  respondContract(db, b, id, 'accept');
  assert.equal(stock(db, P(b), 'gold').qty, 3);
  assert.equal(wallet(db, P(a)).balance, 70_000);
  assert.equal(wallet(db, P(b)).balance, 30_000);
  assert.throws(() => respondContract(db, b, id, 'accept'), /no longer pending/);
  // Acceptor cannot pay → whole swap rolls back.
  const { id: id2 } = createContract(db, a, { to: 'taker', giveResource: 'gold', giveQty: 2, askResource: null, askQty: 9_999_999 });
  assert.throws(() => respondContract(db, b, id2, 'accept'), /Not enough WCU/);
  assert.equal(stock(db, P(a), 'gold').locked, 2, 'still escrowed after failed accept');
  respondContract(db, b, id2, 'decline');
  assert.equal(stock(db, P(a), 'gold').locked, 0);
  assert.equal(stock(db, P(a), 'gold').qty, 2);
  // Expiry refunds.
  const { id: id3 } = createContract(db, a, { to: 'taker', giveResource: null, giveQty: 5_000, askResource: 'gold', askQty: 1 });
  db.prepare('UPDATE trade_contracts SET expires_at = 1 WHERE id = ?').run(id3);
  assert.equal(expireContracts(db), 1);
  assert.equal(wallet(db, P(a)).locked, 0);
  assert.throws(() => createContract(db, a, { to: 'offerer', giveResource: null, giveQty: 1, askResource: 'gold', askQty: 1 }), /yourself/);
  assert.deepEqual(checkInvariants(db), []);
});

// ---------- development projects ----------
test('projects: government starts, citizens fund, construction completes on a later tick', () => {
  const db = freshDb();
  const pres = user(db, 'builder', 'SG'), cit = user(db, 'helper', 'SG');
  assert.throws(() => createProject(db, cit, 'education'), /Requires role/);
  const q = quote(db, countryId(db, 'SG'), 'education');
  const p = createProject(db, pres, 'education');
  assert.throws(() => createProject(db, pres, 'education'), /already active/);
  assert.throws(() => contribute(db, cit, p.id, 1000, 0, 'treasury'), /government members/);
  give(db, cit, null, q.costMoney);
  contribute(db, cit, p.id, 5_000, 0, 'player');
  const r = contribute(db, pres, p.id, q.costMoney, q.costSteel, 'treasury');
  assert.equal(r.started, true);
  const before = Number((db.prepare("SELECT education FROM countries WHERE iso2 = 'SG'").get() as any).education);
  for (let i = 0; i < q.buildTicks; i++) processTick(db);
  const after = Number((db.prepare("SELECT education FROM countries WHERE iso2 = 'SG'").get() as any).education);
  assert.ok(after > before, `education ${before} → ${after}`);
  assert.equal((db.prepare('SELECT status FROM development_projects WHERE id = ?').get(p.id) as any).status, 'completed');
  assert.deepEqual(checkInvariants(db), []);
});

// ---------- engine ----------
test('engine: ticks are deterministic, sequential and conserve the ledger', () => {
  const a = openDb(':memory:'), b = openDb(':memory:');
  seed(a); seed(b);
  for (let i = 0; i < 6; i++) { processTick(a); processTick(b); }
  const snap = (db: any) => JSON.stringify(db.prepare('SELECT iso2, stability, gdp_tick FROM countries ORDER BY id').all())
    + JSON.stringify(db.prepare("SELECT owner_type, owner_id, resource, qty FROM inventories WHERE owner_type != 'player' ORDER BY 1,2,3").all())
    + JSON.stringify(db.prepare('SELECT code, ref_price FROM resources ORDER BY code').all());
  assert.equal(snap(a), snap(b), 'same state + same tick number → same result');
  assert.equal(Number((a.prepare('SELECT MAX(tick_no) AS t FROM ticks').get() as any).t), 6);
  assert.deepEqual(checkInvariants(a), []);
});

test('rankings: all 195 nations ranked; small nations can lead a category', () => {
  const db = freshDb();
  const r = latestRankings(db);
  assert.equal(r.rows.length, 195);
  assert.deepEqual((r.rows as any[]).map(x => Number(x.rank)).sort((x, y) => x - y), Array.from({ length: 195 }, (_, i) => i + 1));
  // Make Tuvalu the technology leader through development projects.
  db.prepare("UPDATE countries SET technology = 99 WHERE iso2 = 'TV'").run();
  processTick(db);
  const tech = latestRankings(db, 'technology_leader', 1).rows[0] as any;
  assert.equal(tech.iso2, 'TV');
  const sum = Object.values(r.weights).reduce((s: number, v: any) => s + v, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, 'weights add up to 100%');
});
