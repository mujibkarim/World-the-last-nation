// World Power Index. Each component is converted to a percentile (0–100) across all
// nations before weighting, so a small nation that leads in one field scores as
// highly in it as a giant does. All inputs are server-side state, so the index
// cannot be pushed by client data.
import type { DB } from '../db.ts';

export const WEIGHTS = { economy: 0.25, technology: 0.20, development: 0.20, welfare: 0.15, diplomacy: 0.10, infrastructure: 0.10 };

function percentiles(values: number[]): number[] {
  const n = values.length;
  const idx = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const pct = n === 1 ? 100 : ((i + j) / 2) / (n - 1) * 100;
    for (let k = i; k <= j; k++) out[idx[k][1]] = pct;
    i = j + 1;
  }
  return out;
}

export function computeRankings(db: DB, tick: number) {
  const cs = db.prepare('SELECT id, gdp_tick, technology, education, healthcare, stability, infrastructure, population_m FROM countries ORDER BY id').all() as any[];
  // Trade network (diplomacy proxy until the Diplomacy Engine ships): distinct partner nations over ~7 days.
  const partners: Record<number, Set<number>> = {};
  for (const t of db.prepare(`SELECT buyer_country AS a, seller_country AS b FROM market_trades
      WHERE tick > ? AND buyer_country IS NOT NULL AND seller_country IS NOT NULL AND buyer_country != seller_country`).all(tick - 168) as any[]) {
    (partners[t.a] ??= new Set()).add(Number(t.b));
    (partners[t.b] ??= new Set()).add(Number(t.a));
  }
  const raw = {
    economy: cs.map(c => Number(c.gdp_tick)),
    technology: cs.map(c => Number(c.technology)),
    development: cs.map(c => (Number(c.education) + Number(c.healthcare)) / 2),
    welfare: cs.map(c => Number(c.stability) * 0.7 + Number(c.healthcare) * 0.3),
    diplomacy: cs.map(c => partners[Number(c.id)]?.size ?? 0),
    infrastructure: cs.map(c => Number(c.infrastructure)),
  };
  const pct: Record<string, number[]> = {};
  for (const k of Object.keys(raw) as (keyof typeof raw)[]) pct[k] = percentiles(raw[k]);
  const wpi = cs.map((_, i) => (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce((s, k) => s + WEIGHTS[k] * pct[k][i], 0));
  const order = wpi.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0] || cs[a[1]].id - cs[b[1]].id);
  const ins = db.prepare(`INSERT OR REPLACE INTO rankings (tick, country_id, economy, technology, development, welfare, diplomacy, infrastructure, wpi, rank)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  order.forEach(([v, i], pos) => {
    const r2 = (x: number) => Math.round(x * 10) / 10;
    ins.run(tick, cs[i].id, r2(pct.economy[i]), r2(pct.technology[i]), r2(pct.development[i]), r2(pct.welfare[i]), r2(pct.diplomacy[i]), r2(pct.infrastructure[i]), r2(v), pos + 1);
  });
}

export const CATEGORIES: Record<string, string> = {
  world_champion: 'wpi', strongest_economy: 'economy', technology_leader: 'technology',
  most_developed: 'development', best_diplomatic_network: 'diplomacy', highest_welfare: 'welfare',
};

export function latestRankings(db: DB, category = 'world_champion', limit = 195) {
  const col = CATEGORIES[category] ?? 'wpi';
  const t = Number((db.prepare('SELECT MAX(tick) AS t FROM rankings').get() as any).t ?? 0);
  const rows = db.prepare(`SELECT r.*, c.iso2, c.name, c.continent FROM rankings r JOIN countries c ON c.id = r.country_id
    WHERE r.tick = ? ORDER BY r.${col} DESC, r.rank ASC LIMIT ?`).all(t, limit);
  return { tick: t, category, weights: WEIGHTS, rows };
}
