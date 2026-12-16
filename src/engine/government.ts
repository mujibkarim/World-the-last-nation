// Country membership and government roles (server-enforced permissions).
// Until the Election Engine ships (Phase 6), the first citizen of a nation becomes
// its interim President; the presidency passes to the longest-serving citizen when they leave.
import type { DB } from '../db.ts';
import { tx } from '../db.ts';
import { config } from '../config.ts';
import { GameError, notify, activity, audit, now } from './core.ts';

export type Role = 'president' | 'minister_economy' | 'minister_development';
export const ROLES: Role[] = ['president', 'minister_economy', 'minister_development'];

export function membershipOf(db: DB, userId: number): { country_id: number; joined_at: number } | null {
  const r = db.prepare('SELECT country_id, joined_at FROM country_members WHERE user_id = ?').get(userId) as any;
  return r ? { country_id: Number(r.country_id), joined_at: Number(r.joined_at) } : null;
}
export function roleOf(db: DB, userId: number): Role | null {
  const r = db.prepare('SELECT role FROM government_roles WHERE user_id = ?').get(userId) as any;
  return r ? r.role : null;
}
export function requireRole(db: DB, userId: number, allowed: Role[]): { countryId: number; role: Role } {
  const m = membershipOf(db, userId);
  const role = roleOf(db, userId);
  if (!m || !role || !allowed.includes(role)) throw new GameError('forbidden', `Requires role: ${allowed.join(' or ')}`, 403);
  return { countryId: m.country_id, role };
}

function assignPresidentIfVacant(db: DB, countryId: number) {
  const has = db.prepare("SELECT 1 FROM government_roles WHERE country_id = ? AND role = 'president'").get(countryId);
  if (has) return;
  const next = db.prepare(`SELECT m.user_id FROM country_members m
    WHERE m.country_id = ? AND m.user_id NOT IN (SELECT user_id FROM government_roles)
    ORDER BY m.joined_at ASC, m.user_id ASC LIMIT 1`).get(countryId) as any;
  const fallback = next ?? db.prepare('SELECT user_id FROM country_members WHERE country_id = ? ORDER BY joined_at ASC LIMIT 1').get(countryId) as any;
  if (!fallback) return;
  const uid = Number(fallback.user_id);
  db.prepare('DELETE FROM government_roles WHERE user_id = ?').run(uid);
  db.prepare("INSERT INTO government_roles (country_id, role, user_id, assigned_at) VALUES (?, 'president', ?, ?)").run(countryId, uid, now());
  notify(db, uid, 'role_assigned', { role: 'president', interim: true });
}

export function joinCountry(db: DB, userId: number, iso2: string, ip: string | null = null) {
  return tx(db, () => {
    const c = db.prepare('SELECT id, name FROM countries WHERE iso2 = ?').get(String(iso2).toUpperCase()) as any;
    if (!c) throw new GameError('not_found', 'Unknown country', 404);
    const countryId = Number(c.id);
    const m = membershipOf(db, userId);
    if (m && m.country_id === countryId) throw new GameError('already_member', 'You are already a citizen of this country');
    if (m) {
      const p = db.prepare('SELECT last_country_change_at FROM player_profiles WHERE user_id = ?').get(userId) as any;
      const wait = Number(p.last_country_change_at) + config.countryChangeCooldownMs - now();
      if (wait > 0) throw new GameError('cooldown', `You can change country again in ${Math.ceil(wait / 3_600_000)} h`, 429);
      // National market orders stay with the nation; personal assets stay with the player.
      db.prepare('DELETE FROM government_roles WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM country_members WHERE user_id = ?').run(userId);
      assignPresidentIfVacant(db, m.country_id);
      db.prepare('UPDATE player_profiles SET last_country_change_at = ? WHERE user_id = ?').run(now(), userId);
    }
    db.prepare('INSERT INTO country_members (user_id, country_id, joined_at) VALUES (?, ?, ?)').run(userId, countryId, now());
    if (!m) db.prepare('UPDATE player_profiles SET last_country_change_at = ? WHERE user_id = ?').run(now(), userId);
    assignPresidentIfVacant(db, countryId);
    activity(db, userId, 'joined_country', { iso2, name: c.name });
    audit(db, userId, 'join_country', { countryId, from: m?.country_id ?? null }, ip);
    return { countryId, role: roleOf(db, userId) };
  });
}

/** President appoints or dismisses ministers. userId = null dismisses. */
export function appointMinister(db: DB, presidentId: number, role: Role, targetUsername: string | null) {
  return tx(db, () => {
    if (role === 'president') throw new GameError('bad_input', 'The presidency cannot be appointed');
    if (!ROLES.includes(role)) throw new GameError('bad_input', 'Unknown role');
    const { countryId } = requireRole(db, presidentId, ['president']);
    db.prepare('DELETE FROM government_roles WHERE country_id = ? AND role = ?').run(countryId, role);
    if (targetUsername) {
      const u = db.prepare('SELECT id FROM users WHERE username = ?').get(targetUsername) as any;
      if (!u) throw new GameError('not_found', 'No such player', 404);
      const target = Number(u.id);
      if (membershipOf(db, target)?.country_id !== countryId) throw new GameError('not_member', 'That player is not a citizen of your nation');
      if (roleOf(db, target)) throw new GameError('has_role', 'That player already holds a government role');
      db.prepare('INSERT INTO government_roles (country_id, role, user_id, assigned_at) VALUES (?, ?, ?, ?)').run(countryId, role, target, now());
      notify(db, target, 'role_assigned', { role });
    }
    audit(db, presidentId, 'appoint', { countryId, role, target: targetUsername });
  });
}

export function resignRole(db: DB, userId: number) {
  tx(db, () => {
    const m = membershipOf(db, userId);
    const role = roleOf(db, userId);
    if (!m || !role) throw new GameError('no_role', 'You hold no government role');
    db.prepare('DELETE FROM government_roles WHERE user_id = ?').run(userId);
    if (role === 'president') {
      // Hand over to the longest-serving citizen other than the one resigning.
      const next = db.prepare(`SELECT user_id FROM country_members WHERE country_id = ? AND user_id != ?
        AND user_id NOT IN (SELECT user_id FROM government_roles) ORDER BY joined_at ASC LIMIT 1`).get(m.country_id, userId) as any;
      if (next) {
        db.prepare("INSERT INTO government_roles (country_id, role, user_id, assigned_at) VALUES (?, 'president', ?, ?)").run(m.country_id, Number(next.user_id), now());
        notify(db, Number(next.user_id), 'role_assigned', { role: 'president', interim: true });
      }
    }
    audit(db, userId, 'resign', { role, countryId: m.country_id });
  });
}

export function setTaxRate(db: DB, userId: number, rate: number) {
  if (!Number.isInteger(rate) || rate < 5 || rate > 40) throw new GameError('bad_input', 'Tax rate must be 5–40 %');
  tx(db, () => {
    const { countryId } = requireRole(db, userId, ['president', 'minister_economy']);
    db.prepare('UPDATE countries SET tax_rate = ? WHERE id = ?').run(rate, countryId);
    audit(db, userId, 'set_tax', { countryId, rate });
  });
}
