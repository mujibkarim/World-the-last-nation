// Seeds resources, all 195 countries, national treasuries and the World Reserve.
// Safe to run repeatedly: it only inserts what is missing.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type DB, tx } from '../db.ts';
import { RESOURCES, RAW, INDUSTRIAL, RESERVE, ensureWallet, mint } from '../engine/core.ts';

const here = dirname(fileURLToPath(import.meta.url));

export interface CountrySeed {
  iso2: string; numeric: string; name: string; capital: string; continent: string;
  populationM: number; lat: number; lon: number; devTier: number; endowment: Record<string, number>;
}
export function loadCountrySeeds(): CountrySeed[] {
  return JSON.parse(readFileSync(join(here, 'countries.json'), 'utf8'));
}

/** Economic size used by the game. Compressed (log) so small nations stay competitive. */
export function economicScale(populationM: number, devTier: number): number {
  return Math.round((0.5 + Math.log10(1 + populationM * 10)) * (0.6 + 0.2 * devTier) * 100) / 100;
}

export function seed(db: DB): { countries: number } {
  return tx(db, () => {
    for (const r of RESOURCES) {
      db.prepare('INSERT OR IGNORE INTO resources (code, category, base_price, ref_price, last_price) VALUES (?, ?, ?, ?, ?)')
        .run(r.code, r.category, r.basePrice, r.basePrice, r.basePrice);
    }
    const reserveIsNew = (db.prepare("SELECT COUNT(*) AS n FROM wallets WHERE owner_type = 'reserve'").get() as any).n === 0;
    if (reserveIsNew) {
      ensureWallet(db, RESERVE);
      mint(db, RESERVE, null, 50_000_000 * 100, 'seed_reserve');
      for (const r of RESOURCES) mint(db, RESERVE, r.code, 20_000, 'seed_reserve');
    }
    const seeds = loadCountrySeeds();
    const insert = db.prepare(`INSERT OR IGNORE INTO countries
      (iso2, iso_numeric, name, capital, continent, population_m, lat, lon, dev_tier, scale,
       technology, education, healthcare, infrastructure, stability)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const c of seeds) {
      const t = c.devTier;
      const scale = economicScale(c.populationM, t);
      const res = insert.run(c.iso2, c.numeric, c.name, c.capital, c.continent, c.populationM, c.lat, c.lon, t, scale,
        8 + 14 * t, 12 + 14 * t, 12 + 13 * t, 10 + 13 * t, 60 + 4 * t);
      if (res.changes === 0) continue;
      const id = Number(res.lastInsertRowid);
      for (const r of RAW) {
        db.prepare('INSERT INTO country_endowments (country_id, resource, level) VALUES (?, ?, ?)').run(id, r, c.endowment[r] ?? 0);
      }
      for (const r of [...RAW, ...INDUSTRIAL]) {
        db.prepare('INSERT INTO production_facilities (country_id, resource, level) VALUES (?, ?, 0)').run(id, r);
      }
      const owner = { type: 'country' as const, id };
      ensureWallet(db, owner);
      mint(db, owner, null, Math.round(20_000 * scale) * 100, 'seed_treasury');
      // Starting national stockpile: a few ticks of food and energy.
      mint(db, owner, 'wheat', Math.round(40 * scale), 'seed_stockpile');
      mint(db, owner, 'oil', Math.round(25 * scale), 'seed_stockpile');
      mint(db, owner, 'steel', Math.round(30 * scale), 'seed_stockpile');
    }
    const n = (db.prepare('SELECT COUNT(*) AS n FROM countries').get() as any).n;
    return { countries: Number(n) };
  });
}
