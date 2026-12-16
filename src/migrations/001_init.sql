-- WORLD: THE LAST NATION — initial schema (SQLite dialect).
-- Money is stored as integer centi-WCU (1 WCU = 100). Quantities are integer units.
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_ip    TEXT,
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER,
  is_banned     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE player_profiles (
  user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name   TEXT NOT NULL,
  avatar         TEXT NOT NULL DEFAULT 'globe',
  language       TEXT NOT NULL DEFAULT 'en',
  bio            TEXT NOT NULL DEFAULT '',
  contribution   INTEGER NOT NULL DEFAULT 0,
  trades_count   INTEGER NOT NULL DEFAULT 0,
  work_count     INTEGER NOT NULL DEFAULT 0,
  last_work_at   INTEGER NOT NULL DEFAULT 0,
  last_country_change_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE countries (
  id            INTEGER PRIMARY KEY,
  iso2          TEXT NOT NULL UNIQUE,
  iso_numeric   TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  capital       TEXT NOT NULL,
  continent     TEXT NOT NULL,
  population_m  REAL NOT NULL,
  lat           REAL NOT NULL,
  lon           REAL NOT NULL,
  dev_tier      INTEGER NOT NULL,
  scale         REAL NOT NULL,
  tax_rate      INTEGER NOT NULL DEFAULT 20,   -- percent
  technology    REAL NOT NULL,
  education     REAL NOT NULL,
  healthcare    REAL NOT NULL,
  infrastructure REAL NOT NULL,
  stability     REAL NOT NULL,
  gdp_tick      INTEGER NOT NULL DEFAULT 0      -- centi-WCU produced in the last tick
);

CREATE TABLE country_endowments (
  country_id INTEGER NOT NULL REFERENCES countries(id),
  resource   TEXT NOT NULL REFERENCES resources(code),
  level      INTEGER NOT NULL CHECK (level BETWEEN 0 AND 3),
  PRIMARY KEY (country_id, resource)
);

CREATE TABLE country_members (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  country_id INTEGER NOT NULL REFERENCES countries(id),
  joined_at  INTEGER NOT NULL
);
CREATE INDEX idx_members_country ON country_members(country_id, joined_at);

CREATE TABLE government_roles (
  country_id  INTEGER NOT NULL REFERENCES countries(id),
  role        TEXT NOT NULL CHECK (role IN ('president','minister_economy','minister_development')),
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at INTEGER NOT NULL,
  PRIMARY KEY (country_id, role)
);
CREATE UNIQUE INDEX idx_roles_user ON government_roles(user_id);

CREATE TABLE resources (
  code       TEXT PRIMARY KEY,
  category   TEXT NOT NULL,
  base_price INTEGER NOT NULL,
  ref_price  INTEGER NOT NULL,
  last_price INTEGER NOT NULL
);

-- Wallets hold money for players, national treasuries, and the World Reserve.
CREATE TABLE wallets (
  owner_type TEXT NOT NULL CHECK (owner_type IN ('player','country','reserve')),
  owner_id   INTEGER NOT NULL,
  balance    INTEGER NOT NULL CHECK (balance >= 0),
  locked     INTEGER NOT NULL DEFAULT 0 CHECK (locked >= 0),
  PRIMARY KEY (owner_type, owner_id)
);

CREATE TABLE inventories (
  owner_type TEXT NOT NULL CHECK (owner_type IN ('player','country','reserve')),
  owner_id   INTEGER NOT NULL,
  resource   TEXT NOT NULL REFERENCES resources(code),
  qty        INTEGER NOT NULL CHECK (qty >= 0),
  locked     INTEGER NOT NULL DEFAULT 0 CHECK (locked >= 0),
  PRIMARY KEY (owner_type, owner_id, resource)
);

CREATE TABLE production_facilities (
  country_id INTEGER NOT NULL REFERENCES countries(id),
  resource   TEXT NOT NULL REFERENCES resources(code),
  level      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (country_id, resource)
);

CREATE TABLE market_orders (
  id         INTEGER PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('player','country')),
  owner_id   INTEGER NOT NULL,
  placed_by  INTEGER NOT NULL REFERENCES users(id),
  resource   TEXT NOT NULL REFERENCES resources(code),
  side       TEXT NOT NULL CHECK (side IN ('buy','sell')),
  price      INTEGER NOT NULL CHECK (price > 0),
  qty        INTEGER NOT NULL CHECK (qty > 0),
  filled     INTEGER NOT NULL DEFAULT 0,
  escrow     INTEGER NOT NULL DEFAULT 0,  -- money still locked for a buy order (centi-WCU)
  status    TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','filled','cancelled')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_orders_book ON market_orders(resource, side, status, price, id);
CREATE INDEX idx_orders_owner ON market_orders(owner_type, owner_id, status);

-- Every movement of money or goods. resource NULL = money.
CREATE TABLE transactions (
  id        INTEGER PRIMARY KEY,
  kind      TEXT NOT NULL,
  from_type TEXT, from_id INTEGER,
  to_type   TEXT, to_id INTEGER,
  resource  TEXT,
  amount    INTEGER NOT NULL CHECK (amount > 0),
  ref       TEXT,
  tick      INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_tx_from ON transactions(from_type, from_id, id);
CREATE INDEX idx_tx_to ON transactions(to_type, to_id, id);

CREATE TABLE market_trades (
  id          INTEGER PRIMARY KEY,
  resource    TEXT NOT NULL,
  price       INTEGER NOT NULL,
  qty         INTEGER NOT NULL,
  buyer_type  TEXT NOT NULL, buyer_id INTEGER NOT NULL,
  seller_type TEXT NOT NULL, seller_id INTEGER NOT NULL,
  buyer_country  INTEGER, seller_country INTEGER,
  tick        INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_trades_res ON market_trades(resource, id);
CREATE INDEX idx_trades_tick ON market_trades(tick);

-- Direct player-to-player offers (trade contracts).
CREATE TABLE trade_contracts (
  id            INTEGER PRIMARY KEY,
  from_user     INTEGER NOT NULL REFERENCES users(id),
  to_user       INTEGER NOT NULL REFERENCES users(id),
  give_resource TEXT,            -- NULL = money
  give_qty      INTEGER NOT NULL CHECK (give_qty > 0),
  ask_resource  TEXT,            -- NULL = money
  ask_qty       INTEGER NOT NULL CHECK (ask_qty > 0),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  resolved_at   INTEGER
);
CREATE INDEX idx_contracts_to ON trade_contracts(to_user, status);
CREATE INDEX idx_contracts_from ON trade_contracts(from_user, status);

CREATE TABLE development_projects (
  id          INTEGER PRIMARY KEY,
  country_id  INTEGER NOT NULL REFERENCES countries(id),
  kind        TEXT NOT NULL,          -- facility:<resource> | education | healthcare | infrastructure | technology
  target_level INTEGER NOT NULL,
  cost_money  INTEGER NOT NULL,
  cost_steel  INTEGER NOT NULL,
  funded_money INTEGER NOT NULL DEFAULT 0,
  funded_steel INTEGER NOT NULL DEFAULT 0,
  build_ticks INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'funding' CHECK (status IN ('funding','building','completed','cancelled')),
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  INTEGER NOT NULL,
  completes_tick INTEGER
);
CREATE INDEX idx_projects_country ON development_projects(country_id, status);
CREATE UNIQUE INDEX idx_projects_one_active ON development_projects(country_id, kind) WHERE status IN ('funding','building');

CREATE TABLE project_contributions (
  id         INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES development_projects(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  source     TEXT NOT NULL CHECK (source IN ('player','treasury')),
  money      INTEGER NOT NULL DEFAULT 0,
  steel      INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE country_stats (
  country_id INTEGER NOT NULL REFERENCES countries(id),
  tick       INTEGER NOT NULL,
  treasury   INTEGER NOT NULL,
  gdp_tick   INTEGER NOT NULL,
  stability  REAL NOT NULL,
  members    INTEGER NOT NULL,
  PRIMARY KEY (country_id, tick)
);

CREATE TABLE rankings (
  tick        INTEGER NOT NULL,
  country_id  INTEGER NOT NULL REFERENCES countries(id),
  economy     REAL NOT NULL,
  technology  REAL NOT NULL,
  development REAL NOT NULL,
  welfare     REAL NOT NULL,
  diplomacy   REAL NOT NULL,
  infrastructure REAL NOT NULL,
  wpi         REAL NOT NULL,
  rank        INTEGER NOT NULL,
  PRIMARY KEY (tick, country_id)
);

CREATE TABLE ticks (
  tick_no      INTEGER PRIMARY KEY,
  processed_at INTEGER NOT NULL,
  summary      TEXT
);

CREATE TABLE notifications (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  data       TEXT NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notif_user ON notifications(user_id, id);

CREATE TABLE chat_messages (
  id         INTEGER PRIMARY KEY,
  channel    TEXT NOT NULL,     -- 'global' | 'country:<id>'
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_chat_channel ON chat_messages(channel, id);

CREATE TABLE activity_log (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_activity_user ON activity_log(user_id, id);

CREATE TABLE audit_logs (
  id         INTEGER PRIMARY KEY,
  actor_id   INTEGER,
  action     TEXT NOT NULL,
  data       TEXT NOT NULL,
  ip         TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE game_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
