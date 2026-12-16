// Central configuration, read from environment variables (see .env.example).
function num(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Invalid number for ${name}: ${v}`);
  return n;
}

// On Railway (or behind any HTTPS proxy host) these defaults are switched on automatically.
const onRailway = !!process.env.RAILWAY_ENVIRONMENT;
const flag = (name: string, def: boolean) => process.env[name] === undefined ? def : process.env[name] === 'true';

export const config = {
  port: num('PORT', 3000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH || './data/world.db',
  // Length of one game tick. Production default = 1 hour. Use 60000 for local testing.
  tickMs: num('TICK_MS', 3_600_000),
  // Ticks that make up one "game day" (daily reports / statistics snapshots).
  ticksPerDay: num('TICKS_PER_DAY', 24),
  workCooldownMs: num('WORK_COOLDOWN_MS', 10 * 60_000),
  countryChangeCooldownMs: num('COUNTRY_CHANGE_COOLDOWN_MS', 7 * 24 * 3_600_000),
  sessionDays: num('SESSION_DAYS', 30),
  maxAccountsPerIpPerDay: num('MAX_ACCOUNTS_PER_IP_PER_DAY', 3),
  startingWallet: num('STARTING_WALLET_WCU', 500) * 100,
  marketFeeBps: num('MARKET_FEE_BPS', 100), // 1%
  maxOpenOrders: num('MAX_OPEN_ORDERS', 20),
  secureCookies: flag('SECURE_COOKIES', onRailway),
  trustProxy: flag('TRUST_PROXY', onRailway),
  disableScheduler: process.env.DISABLE_SCHEDULER === 'true',
};
