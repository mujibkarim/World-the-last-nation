# WORLD: THE LAST NATION

*One Planet. 195 Nations. One Living World.*

A persistent multiplayer strategy game: players join one of 195 countries, work in its economy, trade on a global market, fund national development and push their nation up the World Power Index. Everything is calculated on the server; the browser only shows state and sends intentions.

This is **Milestone 1 (Phases 1–4 + basic Phase 5 multiplayer)** of the master design. See *Status* below for exactly what is and is not built.

---

## Quick start

Requirements: **Node.js 22.18 or newer** (it runs TypeScript directly, no build step).

```bash
npm install          # installs the only dependency: ws (WebSockets)
npm run dev          # fast mode: 1 tick per minute, 20 s work cooldown
# or
npm start            # normal mode: 1 tick per hour
```

Open http://localhost:3000. The database (`data/world.db`) is created and all 195 countries are seeded on first start.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs all automated tests (19 tests) |
| `npm run load-test -- 200 20` | 200 players send 4,000 market orders at once over HTTP, then the ledger is audited |
| `npm run seed` | Creates/migrates the database and seeds countries (also done automatically on start) |
| `npm run tick -- 5` | Runs 5 game ticks by hand (balance testing) |

Configuration lives in environment variables — see `.env.example`.

## How to play

1. **Create an account**, then pick a country on the **World Map** (2D map or 3D globe, search box, colour modes) and become a citizen. The first citizen of a nation becomes its interim President.
2. **My Nation** → *Work a shift* in a sector your nation has deposits of. You keep the output; the nation receives its tax share.
3. **Economy** → sell or buy on the **Global Market** (order book per resource). The **World Reserve** always quotes a bid and an ask, so there is liquidity even with few players. Send **direct offers** to other players (escrowed, atomic swap).
4. **Development projects**: the government starts a project (new facility, education, healthcare, infrastructure, technology); citizens and the treasury fund it with WCU and steel; it completes after its construction time and permanently improves the nation.
5. **Government office** (President / ministers): set the tax rate, appoint ministers, trade national stockpiles, spend the treasury.
6. **Rankings**: the World Power Index updates every tick.

## Game rules (server-side)

- **Currency**: WCU, stored as integer centi-WCU — no floating-point money.
- **Resources (10)**: oil, natural gas, wheat, rice, iron, copper, gold, lithium (raw) · steel, electronics (industrial).
- **Every tick** (default 1 h) for each of the 195 nations: raw production from deposits × facility level → food and energy consumption (shortages trigger imports from the Reserve, or lower stability) → industry (steel = 2 iron + 1 energy, electronics = copper + lithium, scaled by technology) → tax revenue and public-service upkeep → stability drift → storage limits (surplus sold to the Reserve) → construction → price discovery → statistics → rankings.
- **Economic size** is log-compressed from population, so small nations are not hopeless; every nation has at least two resource deposits.
- **Prices** move with supply/demand at the Reserve, scarcity, and player trade prices; orders must stay within 50 %–200 % of the reference price.
- **Fees/taxes**: buyers pay 1 %; player sellers pay ¼ of their nation's tax rate to its treasury.
- **World Power Index** = Economy 25 % · Technology 20 % · Development 20 % · Welfare 15 % · Trade network 10 % · Infrastructure 10 %. Each field is turned into a percentile across all nations before weighting, so a small nation that leads a field gets full marks for it. *Trade network* (distinct partner nations in the last 168 ticks) stands in for Diplomacy until the Diplomacy Engine exists.
- **Statistics are fictional game values.** Country names, capitals, ISO codes, approximate populations and coordinates are real reference data; resource deposits and development tiers are game-balance values.

## Architecture

Modular monolith, as the design asks for the first version.

```
src/
  server.ts          HTTP API, static files, WebSocket hub, tick scheduler
  config.ts          environment configuration
  db.ts              SQLite (node:sqlite), migrations, transactions
  auth.ts            scrypt passwords, sessions, rate limiting
  migrations/        SQL schema (001_init.sql)
  seed/              195-country dataset + seeding
  engine/
    core.ts          ledger: every money/goods movement is logged in `transactions`
    economy.ts       the game tick
    market.ts        order book, matching, World Reserve market maker
    player.ts        work, donations, direct trade contracts
    government.ts    membership, roles, permissions, tax
    projects.ts      development projects
    ranking.ts       World Power Index
public/              browser client (vanilla ES modules, no build step)
  app.js  map.js  i18n.js  styles.css  vendor/d3-lite.js
tests/               node:test suites + ledger invariant checker
scripts/             seed, manual tick, load test
```

**Integrity guarantees**

- Every state change runs in one SQLite transaction. Node executes JavaScript on one thread and `node:sqlite` is synchronous, so two requests can never interleave inside a trade.
- Balances have `CHECK (>= 0)` constraints; escrow is tracked per order and per contract.
- Ticks are idempotent (a tick number is written in the same transaction that applies it) and deterministic (seeded PRNG).
- The test suite audits the ledger after random stress: *held = minted − burned* for money and every resource, and every locked amount is backed by an open order or pending offer.

**Security**: scrypt password hashing; session tokens stored only as SHA-256 hashes; HttpOnly + SameSite=Strict cookies; JSON-only writes (CSRF defence); strict Content-Security-Policy and security headers; rate limits on login, registration, actions and chat; per-IP daily account limit; role checks on the server; prepared statements everywhere; WebSocket requires a valid session; audit log for logins, membership changes, appointments and tax changes.

### Deviations from the recommended stack (and why)

This milestone was built in an environment **without internet access for package installation**, so it uses what Node.js ships with:

| Recommended | Used now | Upgrade path |
|---|---|---|
| PostgreSQL + PostGIS | SQLite via built-in `node:sqlite` | Schema is plain SQL with explicit FKs/indexes; port `001_init.sql` to Postgres and swap `db.ts`. Needed before running more than one server process. |
| Redis + BullMQ | In-process scheduler (idempotent ticks) | Move `processTick` into a BullMQ worker. |
| React + Vite + Tailwind | Vanilla ES modules + hand-written CSS | Views are already separated per screen; can be ported one by one. |
| MapLibre GL + CesiumJS | d3-geo (bundled locally): SVG 2D map + a per-pixel canvas 3D globe with satellite imagery, live day/night line, nation colours, labels and resource layers | Country polygons are standard GeoJSON, so they drop into MapLibre/Cesium layers directly. Cesium satellite imagery needs a Cesium ion token. |

The map boundaries are loaded at runtime from jsDelivr (`world-atlas@2`, Natural Earth 1:50m, public domain). If that download fails, the game still works through the country search list. Small states missing at 1:50m (e.g. Tuvalu, Vatican City) are drawn as dots at their coordinates.

## Status

**Done and tested in this milestone**

- 195 countries seeded (ISO codes, capitals, continents, populations, coordinates, deposits); interactive 2D map + 3D globe with selection, hover, zoom/pan/rotate, search, 4 colour modes
- Registration, login, logout, sessions, profile (display name, avatar, language, bio), statistics, activity history, notifications
- Country membership with change cooldown; President / Minister of Economy / Minister of Development with server-enforced permissions
- Country dashboard: treasury, output, stability, citizens, tax, development indices, WPI breakdown, stockpile, deposits, facilities, government, top contributors, history
- Economy engine (production, consumption, industry, imports, taxes, upkeep, storage, prices), 10 resources
- Global marketplace (order book, price-time priority, escrow, fees, World Reserve liquidity, anti-manipulation price band, self-dealing guard, order limits) and player-to-player offers
- Development projects with money + steel costs, construction time and permanent effects
- World Power Index and 6 ranking categories
- Live updates over WebSocket (ticks, trades, notifications), global and national chat
- English, German, Persian and Dari, with right-to-left layout and localised numbers/dates/country names
- Responsive desktop + mobile layout

**Not built yet (next milestones)**

- Phase 6: elections, parliament, proposals/referendums, impeachment, alliances, treaties, sanctions, World Council
- Phase 7: world events engine, seasons and seasonal rewards
- Research module, World News feed, premium/cosmetic monetisation
- PostgreSQL/PostGIS, Redis/BullMQ, horizontal scaling; email verification and password reset
- Docker image was written but **not built or run here** (no network to pull `node:22-alpine`)

**Measured, not claimed**: the load test on a 2-core sandbox handled 200 concurrent players sending 4,000 orders in ~6 s (≈670 requests/s, p50 52 ms, p95 196 ms) with zero ledger discrepancies. That says nothing yet about millions of users; scaling requires the Postgres/Redis upgrade above and real infrastructure testing.

## Deployment

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). API reference: [`docs/API.md`](docs/API.md).

## Third-party data and code

- Globe imagery: NASA Blue Marble and Black Marble (public domain), loaded at runtime from the `three-globe` package on jsDelivr. Without it the globe falls back to flat colours.
- Natural Earth boundaries — public domain; distributed via `world-atlas` (ISC).
- d3-geo, d3-zoom, d3-selection, d3-drag — ISC, bundled in `public/vendor/d3-lite.js`.
- ws — MIT.
- Country names in other languages come from the browser's `Intl.DisplayNames` (CLDR).
- Country names, capitals and borders follow common international reference data; where a status is disputed, the capital field says so. Inclusion of a country does not express a political position.
