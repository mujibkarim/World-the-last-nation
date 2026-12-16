// Concurrency + load test: N players hammer the market over real HTTP at the same time,
// then the ledger is checked for duplicated or lost money and goods.
// Usage: npm run load-test -- [players=200] [ordersPerPlayer=20]
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server.ts';
import { openDb } from '../src/db.ts';
import { seed } from '../src/seed/seed.ts';
import { register, login } from '../src/auth.ts';
import { joinCountry } from '../src/engine/government.ts';
import { mint } from '../src/engine/core.ts';
import { processTick } from '../src/engine/economy.ts';
import { checkInvariants } from '../tests/helpers.ts';

const players = Number(process.argv[2] ?? 200);
const perPlayer = Number(process.argv[3] ?? 20);
const db = openDb(':memory:');
seed(db);
processTick(db);
const isos = (db.prepare('SELECT iso2 FROM countries').all() as any[]).map(r => r.iso2);
const tokens: string[] = [];
for (let i = 0; i < players; i++) {
  const { id } = register(db, { username: 'load' + i, email: `load${i}@test.local`, password: 'load-test-pass' }, `172.16.${i >> 8}.${i & 255}`);
  joinCountry(db, id, isos[i % isos.length]);
  mint(db, { type: 'player', id }, null, 5_000_000, 'test_grant');
  for (const r of ['oil', 'wheat', 'iron']) mint(db, { type: 'player', id }, r, 500, 'test_grant');
  tokens.push(login(db, { login: 'load' + i, password: 'load-test-pass' }, '127.0.0.1').token);
}
const app = createApp(db);
await new Promise<void>(r => app.server.listen(0, '127.0.0.1', () => r()));
const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
const prices: Record<string, number> = {};
for (const r of db.prepare('SELECT code, ref_price FROM resources').all() as any[]) prices[r.code] = Number(r.ref_price);

let ok = 0, rejected = 0, errors = 0;
const latencies: number[] = [];
const t0 = Date.now();
await Promise.all(tokens.map(async (tok, i) => {
  for (let k = 0; k < perPlayer; k++) {
    const res = ['oil', 'wheat', 'iron'][(i + k) % 3];
    const side = (i + k) % 2 ? 'buy' : 'sell';
    const price = Math.round(prices[res] * (0.93 + ((i * 7 + k * 13) % 15) / 100));
    const s = Date.now();
    try {
      const r = await fetch(base + '/api/orders', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'wtln_session=' + tok },
        body: JSON.stringify({ actAs: 'player', resource: res, side, price, qty: 1 + ((i + k) % 9) }),
      });
      latencies.push(Date.now() - s);
      if (r.ok) ok++; else if (r.status < 500) rejected++; else errors++;
      await r.arrayBuffer();
    } catch { errors++; }
  }
}));
const secs = (Date.now() - t0) / 1000;
latencies.sort((a, b) => a - b);
const pct = (p: number) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))];
const fills = Number((db.prepare('SELECT COUNT(*) AS n FROM market_trades').get() as any).n);
const problems = checkInvariants(db);
console.log(JSON.stringify({
  players, requests: players * perPlayer, ok, rejected, serverErrors: errors, fills,
  seconds: secs, requestsPerSecond: Math.round(players * perPlayer / secs), p50ms: pct(0.5), p95ms: pct(0.95), p99ms: pct(0.99),
  ledgerProblems: problems,
}, null, 2));
await app.close();
process.exit(problems.length || errors ? 1 : 0);
