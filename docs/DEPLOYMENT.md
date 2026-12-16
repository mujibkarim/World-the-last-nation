# Deployment guide

The game is one Node.js process with one SQLite file. Whatever host you use, it needs:

1. **Node.js 22.18+** (or Docker),
2. a **persistent disk** for `DB_PATH` (otherwise the world resets on every deploy),
3. **HTTPS**, then set `SECURE_COOKIES=true`,
4. `TRUST_PROXY=true` if the host puts a proxy/load balancer in front (most PaaS do),
5. exactly **one instance** (SQLite + the in-process tick scheduler are single-node in this milestone).

## Option A — Docker on any VPS

```bash
git clone <your-repo> world && cd world
docker compose up -d --build
```

The world is stored in the `world-data` volume. Put Caddy or nginx in front for HTTPS, e.g. a Caddyfile:

```
play.example.com {
  reverse_proxy localhost:3000
}
```

Then set `SECURE_COOKIES: "true"` and `TRUST_PROXY: "true"` in `docker-compose.yml` and run `docker compose up -d` again.

## Option B — Render / Railway / Fly.io (from a GitHub repo)

1. Push this folder to a GitHub repository.
2. Create a new web service from the repo. Choose **Docker** (uses the included `Dockerfile`).
3. Attach a **persistent volume/disk** mounted at `/app/data`.
4. Environment: `SECURE_COOKIES=true`, `TRUST_PROXY=true`, optionally `TICK_MS`.
5. Health check path: `/api/health`. Instances: **1**.

WebSockets work on all three platforms without extra settings.

## Option C — plain Node.js

```bash
npm install --omit=dev
DB_PATH=/var/lib/world/world.db SECURE_COOKIES=true TRUST_PROXY=true npm start
```

Run it under systemd or pm2 so it restarts automatically.

## Backups

SQLite in WAL mode can be copied safely with its own backup command while the game runs:

```bash
sqlite3 /app/data/world.db ".backup '/backups/world-$(date +%F-%H%M).db'"
```

Schedule it hourly (cron) and keep copies off the server. To restore: stop the game, replace `world.db` (and remove `world.db-wal` / `world.db-shm`), start again.

## Monitoring

- `GET /api/health` → `{ ok, tick, time }` — alert if `tick` stops increasing.
- Server errors are written to stdout/stderr; collect them with your host's log viewer.
- The `ticks` table records when every tick ran and a short summary; `audit_logs` records logins and government actions.

## Upgrading the schema

Add a new file `src/migrations/002_<name>.sql`. It runs automatically, once, on the next start.
