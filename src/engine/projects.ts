// National development projects. Every project has a money cost, a steel requirement,
// a construction time and a concrete long-term effect. Citizens and the treasury fund them.
import type { DB } from '../db.ts';
import { tx } from '../db.ts';
import { GameError, RAW, INDUSTRIAL, burn, currentTick, notify, activity, wallet, stock, now } from './core.ts';
import { membershipOf, requireRole, roleOf } from './government.ts';

export const INDEX_KINDS = ['education', 'healthcare', 'infrastructure', 'technology'] as const;

export function projectKinds(): string[] {
  return [...INDEX_KINDS, ...[...RAW, ...INDUSTRIAL].map(r => `facility:${r}`)];
}

export function quote(db: DB, countryId: number, kind: string) {
  const c = db.prepare('SELECT * FROM countries WHERE id = ?').get(countryId) as any;
  if (!c) throw new GameError('not_found', 'Country not found', 404);
  const sq = Math.sqrt(Number(c.scale));
  if (kind.startsWith('facility:')) {
    const res = kind.slice(9);
    if (![...RAW, ...INDUSTRIAL].includes(res)) throw new GameError('bad_input', 'Unknown facility');
    if (RAW.includes(res)) {
      const e = db.prepare('SELECT level FROM country_endowments WHERE country_id = ? AND resource = ?').get(countryId, res) as any;
      if (Number(e?.level ?? 0) === 0) throw new GameError('not_endowed', 'This nation has no deposits of that resource');
    }
    const f = db.prepare('SELECT level FROM production_facilities WHERE country_id = ? AND resource = ?').get(countryId, res) as any;
    const level = Number(f.level);
    if (level >= 10) throw new GameError('max_level', 'Facility is at maximum level');
    return {
      kind, targetLevel: level + 1,
      costMoney: Math.round(2500 * sq * Math.pow(1 + level, 1.5)) * 100,
      costSteel: 15 * (1 + level),
      buildTicks: 2 + level,
      effect: `+25% ${res} output (level ${level} → ${level + 1})`,
    };
  }
  if ((INDEX_KINDS as readonly string[]).includes(kind)) {
    const v = Number(c[kind]);
    if (v >= 99) throw new GameError('max_level', 'Already at maximum');
    const gain = Math.max(1, Math.round((100 - v) * 0.12));
    return {
      kind, targetLevel: Math.min(100, Math.round(v + gain)),
      costMoney: Math.round(2000 * sq * (1 + v / 25)) * 100,
      costSteel: Math.round(10 + v / 5),
      buildTicks: 3,
      effect: `${kind} ${Math.round(v)} → ${Math.min(100, Math.round(v + gain))}`,
    };
  }
  throw new GameError('bad_input', 'Unknown project kind');
}

export function createProject(db: DB, userId: number, kind: string) {
  return tx(db, () => {
    const { countryId } = requireRole(db, userId, ['president', 'minister_development', 'minister_economy']);
    const q = quote(db, countryId, kind);
    const active = db.prepare("SELECT 1 FROM development_projects WHERE country_id = ? AND kind = ? AND status IN ('funding','building')").get(countryId, kind);
    if (active) throw new GameError('duplicate', 'A project of this kind is already active');
    const r = db.prepare(`INSERT INTO development_projects (country_id, kind, target_level, cost_money, cost_steel, build_ticks, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(countryId, kind, q.targetLevel, q.costMoney, q.costSteel, q.buildTicks, userId, now());
    activity(db, userId, 'project_created', { kind });
    return { id: Number(r.lastInsertRowid), ...q };
  });
}

/** Contribute money and/or steel. source=treasury spends national funds (government only). */
export function contribute(db: DB, userId: number, projectId: number, money: number, steel: number, source: 'player' | 'treasury') {
  money = Number(money || 0); steel = Number(steel || 0);
  if (!Number.isSafeInteger(money) || !Number.isSafeInteger(steel) || money < 0 || steel < 0 || money + steel === 0) {
    throw new GameError('bad_input', 'Give a positive amount of WCU and/or steel');
  }
  return tx(db, () => {
    const p = db.prepare('SELECT * FROM development_projects WHERE id = ?').get(projectId) as any;
    if (!p) throw new GameError('not_found', 'Project not found', 404);
    if (p.status !== 'funding') throw new GameError('not_funding', 'Project is not collecting funds');
    const m = membershipOf(db, userId);
    if (!m || m.country_id !== Number(p.country_id)) throw new GameError('forbidden', 'Only citizens of this nation can contribute', 403);
    const payer = source === 'treasury' ? { type: 'country' as const, id: m.country_id } : { type: 'player' as const, id: userId };
    if (source === 'treasury') {
      const role = roleOf(db, userId);
      if (!role) throw new GameError('forbidden', 'Only government members can spend treasury funds', 403);
    }
    const needMoney = Number(p.cost_money) - Number(p.funded_money);
    const needSteel = Number(p.cost_steel) - Number(p.funded_steel);
    const m2 = Math.min(money, needMoney), s2 = Math.min(steel, needSteel);
    if (m2 + s2 === 0) throw new GameError('nothing_needed', 'That part is already fully funded');
    const tick = currentTick(db);
    burn(db, payer, null, m2, 'project_spend', `project:${projectId}`, tick);
    burn(db, payer, 'steel', s2, 'project_spend', `project:${projectId}`, tick);
    db.prepare('UPDATE development_projects SET funded_money = funded_money + ?, funded_steel = funded_steel + ? WHERE id = ?').run(m2, s2, projectId);
    db.prepare('INSERT INTO project_contributions (project_id, user_id, source, money, steel, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(projectId, userId, source, m2, s2, now());
    if (source === 'player') {
      const steelRef = (db.prepare("SELECT ref_price FROM resources WHERE code = 'steel'").get() as any).ref_price;
      db.prepare('UPDATE player_profiles SET contribution = contribution + ? WHERE user_id = ?').run(Math.round((m2 + s2 * Number(steelRef)) / 100), userId);
    }
    const after = db.prepare('SELECT funded_money, cost_money, funded_steel, cost_steel, build_ticks FROM development_projects WHERE id = ?').get(projectId) as any;
    let started = false;
    if (Number(after.funded_money) >= Number(after.cost_money) && Number(after.funded_steel) >= Number(after.cost_steel)) {
      db.prepare("UPDATE development_projects SET status = 'building', completes_tick = ? WHERE id = ?").run(tick + Number(after.build_ticks), projectId);
      started = true;
    }
    activity(db, userId, 'project_contribution', { projectId, money: m2, steel: s2, source });
    return { money: m2, steel: s2, started };
  });
}

export function cancelProject(db: DB, userId: number, projectId: number) {
  tx(db, () => {
    const { countryId } = requireRole(db, userId, ['president']);
    const p = db.prepare('SELECT country_id, status FROM development_projects WHERE id = ?').get(projectId) as any;
    if (!p || Number(p.country_id) !== countryId) throw new GameError('not_found', 'Project not found', 404);
    if (p.status !== 'funding') throw new GameError('not_funding', 'Only projects still collecting funds can be cancelled');
    // Funds already spent on preparation are not refunded (documented game rule).
    db.prepare("UPDATE development_projects SET status = 'cancelled' WHERE id = ?").run(projectId);
  });
}

/** Called by the tick: finishes construction and applies the effect. */
export function completeProjects(db: DB, tick: number): number {
  const due = db.prepare("SELECT * FROM development_projects WHERE status = 'building' AND completes_tick <= ?").all(tick) as any[];
  for (const p of due) {
    const cid = Number(p.country_id);
    if (String(p.kind).startsWith('facility:')) {
      db.prepare('UPDATE production_facilities SET level = MAX(level, ?) WHERE country_id = ? AND resource = ?').run(Number(p.target_level), cid, p.kind.slice(9));
    } else {
      db.prepare(`UPDATE countries SET ${p.kind} = MAX(${p.kind}, ?) WHERE id = ?`).run(Number(p.target_level), cid);
    }
    db.prepare("UPDATE development_projects SET status = 'completed' WHERE id = ?").run(p.id);
    const people = db.prepare('SELECT DISTINCT user_id FROM project_contributions WHERE project_id = ? UNION SELECT user_id FROM government_roles WHERE country_id = ?').all(p.id, cid) as any[];
    for (const u of people) notify(db, Number(u.user_id), 'project_completed', { projectId: Number(p.id), kind: p.kind });
  }
  return due.length;
}

export function listProjects(db: DB, countryId: number) {
  return db.prepare(`SELECT id, kind, target_level, cost_money, cost_steel, funded_money, funded_steel, build_ticks, status, completes_tick, created_at
    FROM development_projects WHERE country_id = ? AND (status IN ('funding','building') OR created_at > ?) ORDER BY id DESC LIMIT 30`)
    .all(countryId, now() - 7 * 86_400_000);
}

export { wallet, stock };
