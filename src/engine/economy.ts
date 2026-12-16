// The game tick: production, consumption, essential imports, tax revenue, upkeep,
// surplus sales, construction, price discovery, statistics and rankings.
// A tick number is processed at most once (the `ticks` row is written in the same
// transaction), so a crash or a double scheduler call cannot apply a tick twice.
import type { DB } from '../db.ts';
import { tx, getState, setState } from '../db.ts';
import {
  RAW, INDUSTRIAL, RESOURCES, RESERVE, type Owner, mint, burn, transferMoney, transferGoods, stock, wallet, rng, now,
} from './core.ts';
import { reserveQuotes } from './market.ts';
import { completeProjects } from './projects.ts';
import { expireContracts } from './player.ts';
import { computeRankings } from './ranking.ts';

export const FOOD = ['wheat', 'rice'];
export const ENERGY = ['oil', 'gas'];

interface CountryRow {
  id: number; iso2: string; scale: number; dev_tier: number; tax_rate: number; technology: number; education: number;
  healthcare: number; infrastructure: number; stability: number;
}

function prices(db: DB): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of db.prepare('SELECT code, ref_price FROM resources').all() as any[]) out[r.code] = Number(r.ref_price);
  return out;
}

/** Take up to `need` units from a group of resources; returns units still missing. */
function consume(db: DB, o: Owner, group: string[], need: number, tick: number): number {
  for (const r of group) {
    if (need <= 0) break;
    const s = stock(db, o, r);
    const take = Math.min(need, s.qty - s.locked);
    if (take > 0) { burn(db, o, r, take, 'consumption', null, tick); need -= take; }
  }
  return need;
}

/** Buys missing essentials from the World Reserve if the treasury can pay. Returns units still missing. */
function essentialImport(db: DB, o: Owner, group: string[], missing: number, p: Record<string, number>, tick: number): number {
  for (const r of group) {
    if (missing <= 0) break;
    const { ask } = reserveQuotes(p[r]);
    const w = wallet(db, o);
    const affordable = Math.floor((w.balance - w.locked) / ask);
    const avail = stock(db, RESERVE, r).qty;
    const q = Math.min(missing, affordable, avail);
    if (q > 0) {
      transferMoney(db, o, RESERVE, q * ask, 'essential_import', r, tick);
      transferGoods(db, RESERVE, o, r, q, 'essential_import', r, tick);
      burn(db, o, r, q, 'consumption', null, tick);
      missing -= q;
    }
  }
  return missing;
}

export function processTick(db: DB): { tick: number; skipped?: boolean; summary?: any } {
  return tx(db, () => {
    const last = Number((db.prepare('SELECT MAX(tick_no) AS t FROM ticks').get() as any).t ?? 0);
    const tick = last + 1;
    const exists = db.prepare('SELECT 1 FROM ticks WHERE tick_no = ?').get(tick);
    if (exists) return { tick, skipped: true };
    const rand = rng(tick * 7919);
    const p = prices(db);
    const countries = db.prepare('SELECT * FROM countries ORDER BY id').all() as unknown as CountryRow[];
    let produced = 0, shortages = 0;

    for (const c of countries) {
      const o: Owner = { type: 'country', id: Number(c.id) };
      const S = Number(c.scale), T = Number(c.dev_tier);
      const fac: Record<string, number> = {};
      for (const f of db.prepare('SELECT resource, level FROM production_facilities WHERE country_id = ?').all(c.id) as any[]) fac[f.resource] = Number(f.level);
      let gdp = 0;

      // 1. Raw production.
      for (const e of db.prepare('SELECT resource, level FROM country_endowments WHERE country_id = ? AND level > 0').all(c.id) as any[]) {
        const units = Math.round(Number(e.level) * 5 * S * (1 + 0.25 * fac[e.resource]));
        mint(db, o, e.resource, units, 'production', null, tick);
        gdp += units * p[e.resource]; produced += units;
      }

      // 2. Consumption of food and energy by the population; shortages trigger imports.
      const foodNeed = Math.round(S * 5);
      const energyNeed = Math.round(S * (1 + 0.8 * T));
      let missingFood = consume(db, o, FOOD, foodNeed, tick);
      let missingEnergy = consume(db, o, ENERGY, energyNeed, tick);
      if (missingFood > 0) missingFood = essentialImport(db, o, FOOD, missingFood, p, tick);
      if (missingEnergy > 0) missingEnergy = essentialImport(db, o, ENERGY, missingEnergy, p, tick);
      let stability = Number(c.stability);
      if (missingFood > 0) { stability -= 4 * missingFood / foodNeed; shortages++; }
      if (missingEnergy > 0) { stability -= 2 * missingEnergy / energyNeed; shortages++; }

      // 3. Industry: steel = 2 iron + 1 energy, electronics = 1 copper + 1 lithium.
      const steelCap = Math.round(S * (0.5 + 0.5 * T) * (1 + 0.25 * fac.steel));
      const iron = stock(db, o, 'iron'), ironFree = iron.qty - iron.locked;
      const energyFree = ENERGY.reduce((a, r) => { const s = stock(db, o, r); return a + s.qty - s.locked; }, 0);
      const steel = Math.min(steelCap, Math.floor(ironFree / 2), energyFree);
      if (steel > 0) {
        burn(db, o, 'iron', steel * 2, 'industry_input', 'steel', tick);
        consume(db, o, ENERGY, steel, tick);
        mint(db, o, 'steel', steel, 'production', null, tick);
        gdp += steel * (p.steel - 2 * p.iron);
      }
      const elecCap = Math.round(S * Math.max(0, T - 1) * 0.4 * (1 + 0.25 * fac.electronics) * (Number(c.technology) / 60));
      const cu = stock(db, o, 'copper'), li = stock(db, o, 'lithium');
      const elec = Math.min(elecCap, cu.qty - cu.locked, li.qty - li.locked);
      if (elec > 0) {
        burn(db, o, 'copper', elec, 'industry_input', 'electronics', tick);
        burn(db, o, 'lithium', elec, 'industry_input', 'electronics', tick);
        mint(db, o, 'electronics', elec, 'production', null, tick);
        gdp += elec * (p.electronics - p.copper - p.lithium);
      }

      // 4. Tax revenue from the (simulated) private economy, and public-service upkeep.
      const tax = Number(c.tax_rate);
      const privateEconomy = S * 2000 * (0.6 + stability / 250 + (Number(c.education) + Number(c.technology)) / 400) * 100;
      const revenue = Math.round(privateEconomy * Math.pow(tax / 20, 0.8) * 0.2);
      mint(db, o, null, revenue, 'tax_revenue', null, tick);
      gdp += Math.round(privateEconomy);
      const upkeep = Math.round(S * 150 * (0.5 + Number(c.healthcare) / 100) * 100);
      const w = wallet(db, o);
      const pay = Math.min(upkeep, w.balance - w.locked);
      burn(db, o, null, pay, 'upkeep', null, tick);
      if (pay < upkeep) stability -= 1;

      // 5. Stability drifts toward a baseline set by welfare and taxes.
      const baseline = 45 + Number(c.healthcare) / 4 + Number(c.education) / 10 - Math.max(0, tax - 25) * 1.2 + Math.max(0, 15 - tax) * 0.3;
      stability += (baseline - stability) * 0.05 + (rand() - 0.5) * 0.6;
      stability = Math.max(0, Math.min(100, stability));

      // 6. Storage limits: surplus beyond capacity is sold to the World Reserve at a discount.
      const cap = Math.round(S * 60 * (1 + Number(c.infrastructure) / 100));
      for (const r of [...RAW, ...INDUSTRIAL]) {
        const s = stock(db, o, r);
        const excess = s.qty - s.locked - cap;
        if (excess > 0) {
          const price = Math.floor(p[r] * 0.9);
          const rw = wallet(db, RESERVE);
          const q = Math.min(excess, Math.floor(rw.balance / price));
          if (q > 0) {
            transferGoods(db, o, RESERVE, r, q, 'surplus_sale', null, tick);
            transferMoney(db, RESERVE, o, q * price, 'surplus_sale', r, tick);
          }
        }
      }
      db.prepare('UPDATE countries SET stability = ?, gdp_tick = ? WHERE id = ?').run(Math.round(stability * 100) / 100, Math.round(gdp), c.id);
    }

    // 7. Construction.
    const completed = completeProjects(db, tick);

    // 8. Price discovery from World Reserve flows and player trades since the last tick.
    const lastTx = Number(getState(db, 'price_last_tx', '0'));
    const maxTx = Number((db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM transactions').get() as any).m);
    for (const r of RESOURCES) {
      const sold = Number((db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE id > ? AND id <= ? AND resource = ? AND from_type = 'reserve' AND to_type IS NOT NULL`).get(lastTx, maxTx, r.code) as any).s);
      const bought = Number((db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE id > ? AND id <= ? AND resource = ? AND to_type = 'reserve'`).get(lastTx, maxTx, r.code) as any).s);
      // The World Reserve stands for the rest of the world economy: its stock drifts back
      // toward a target (outside demand absorbs gluts, outside supply eases shortages).
      const TARGET = 20_000;
      let reserveStock = stock(db, RESERVE, r.code).qty;
      const drift = Math.round((TARGET - reserveStock) * 0.02);
      if (drift > 0) mint(db, RESERVE, r.code, drift, 'world_supply', null, tick);
      if (drift < 0) burn(db, RESERVE, r.code, -drift, 'world_demand', null, tick);
      reserveStock += drift;
      let ref = p[r.code];
      const flow = (sold - bought) / Math.max(1, sold + bought);
      const scarcityTarget = r.basePrice * Math.min(2, Math.max(0.5, Math.pow(TARGET / Math.max(1, reserveStock), 0.25)));
      ref = ref + (scarcityTarget - ref) * 0.1;
      ref = ref * Math.min(1.03, Math.max(0.97, 1 + 0.03 * flow));
      const vw = db.prepare(`SELECT SUM(price * qty) AS v, SUM(qty) AS q FROM market_trades WHERE tick = ? AND resource = ?
        AND buyer_type != 'reserve' AND seller_type != 'reserve'`).get(tick - 1, r.code) as any;
      if (Number(vw.q) > 0) ref = 0.8 * ref + 0.2 * (Number(vw.v) / Number(vw.q));
      ref = Math.round(Math.min(r.basePrice * 4, Math.max(r.basePrice * 0.25, ref)));
      db.prepare('UPDATE resources SET ref_price = ? WHERE code = ?').run(ref, r.code);
    }
    setState(db, 'price_last_tx', String(maxTx));

    // 9. Housekeeping, statistics, rankings.
    const expired = expireContracts(db);
    const members: Record<number, number> = {};
    for (const r of db.prepare('SELECT country_id, COUNT(*) AS n FROM country_members GROUP BY country_id').all() as any[]) members[Number(r.country_id)] = Number(r.n);
    const statIns = db.prepare('INSERT INTO country_stats (country_id, tick, treasury, gdp_tick, stability, members) VALUES (?, ?, ?, ?, ?, ?)');
    for (const c of db.prepare('SELECT id, gdp_tick, stability FROM countries').all() as any[]) {
      statIns.run(c.id, tick, wallet(db, { type: 'country', id: Number(c.id) }).balance, Number(c.gdp_tick), Number(c.stability), members[Number(c.id)] ?? 0);
    }
    db.prepare('DELETE FROM country_stats WHERE tick < ?').run(tick - 24 * 30);
    computeRankings(db, tick);
    db.prepare('DELETE FROM rankings WHERE tick < ?').run(tick - 48);

    const summary = { produced, shortages, completed, expired };
    db.prepare('INSERT INTO ticks (tick_no, processed_at, summary) VALUES (?, ?, ?)').run(tick, now(), JSON.stringify(summary));
    return { tick, summary };
  });
}
