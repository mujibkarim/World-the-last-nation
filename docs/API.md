# API reference

Base URL: the game server (e.g. `http://localhost:3000`). All responses are JSON.

- **Money** is always an integer in **centi-WCU** (100 = 1 WCU). Quantities are integer units.
- **Writes** (`POST`, `PATCH`, `DELETE`) must send `Content-Type: application/json`, otherwise `415`.
- **Auth**: log in to receive an HttpOnly session cookie `wtln_session`. 🔒 = requires it.
- **Errors**: `{ "error": "<code>", "message": "<text>" }` with status 400/401/403/404/409/413/415/429/500.
- Limits: 10 login/registration attempts per minute per IP · 60 actions per minute per player · 8 chat messages per 30 s · 3 new accounts per IP per day.

## Public

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | `{ ok, tick, time }` |
| GET | `/api/session` | `{ user: <same as /api/me> \| null }` |
| GET | `/api/world` | tick, next tick time, 195 countries (summary, rank, WPI, citizens, stability), 10 resources with reference price and Reserve bid/ask, player and online counts |
| GET | `/api/countries/:iso2` | full nation dashboard: indices, treasury, stockpile, deposits, facilities, government, top contributors, 48-tick history, latest ranking, projects |
| GET | `/api/market/:resource` | order book (aggregated bids/asks), Reserve quotes and stock, last 20 trades |
| GET | `/api/rankings?category=` | `world_champion` (default), `strongest_economy`, `technology_leader`, `most_developed`, `best_diplomatic_network`, `highest_welfare` |
| GET | `/api/rankings/categories` | category names |
| GET | `/api/projects/kinds` | project kinds |
| GET | `/api/players/:username` | public profile |

## Accounts

| Method | Path | Body |
|---|---|---|
| POST | `/api/auth/register` | `{ username, email, password, language? }` → also logs in |
| POST | `/api/auth/login` | `{ login, password }` (login = username or email) |
| POST | `/api/auth/logout` | `{}` |
| GET 🔒 | `/api/me` | profile, wallet `{balance, locked}`, inventory, country, role, cooldowns, unread count |
| PATCH 🔒 | `/api/me` | any of `{ displayName, avatar, language (en/de/fa/prs), bio }` |
| POST 🔒 | `/api/me/country` | `{ iso2 }` — join or change nation (cooldown applies) |
| GET 🔒 | `/api/notifications` · POST `/api/notifications/read` | |
| GET 🔒 | `/api/activity` | last 50 actions |

## Economy

| Method | Path | Body / notes |
|---|---|---|
| POST 🔒 | `/api/work` | `{ resource }` — raw resource your nation has deposits of; cooldown |
| POST 🔒 | `/api/donate` | `{ amount }` centi-WCU to your national treasury |
| GET 🔒 | `/api/orders` | `{ mine, national }` |
| POST 🔒 | `/api/orders` | `{ actAs: "player"\|"country", resource, side: "buy"\|"sell", price, qty }` → `{ orderId, fills[] }`. `country` requires President or Minister of Economy. Price must be within 50–200 % of the reference price. |
| DELETE 🔒 | `/api/orders/:id` | cancels and refunds the escrow |
| GET 🔒 | `/api/contracts` | your direct offers |
| POST 🔒 | `/api/contracts` | `{ to: username, giveResource (null = WCU), giveQty, askResource (null = WCU), askQty }` |
| POST 🔒 | `/api/contracts/:id/accept\|decline\|cancel` | |

## Government and development

| Method | Path | Body / role |
|---|---|---|
| POST 🔒 | `/api/gov/tax` | `{ rate }` 5–40 · President or Minister of Economy |
| POST 🔒 | `/api/gov/appoint` | `{ role: minister_economy\|minister_development, username \| null }` · President (null dismisses) |
| POST 🔒 | `/api/gov/resign` | `{}` |
| GET 🔒 | `/api/projects/quote?kind=` | cost, steel, build ticks, effect for your nation |
| POST 🔒 | `/api/projects` | `{ kind }` · any government role |
| POST 🔒 | `/api/projects/:id/contribute` | `{ money, steel, source: "player"\|"treasury" }` (treasury needs a role) |
| POST 🔒 | `/api/projects/:id/cancel` | President, only while funding |

## Chat

| Method | Path | Body |
|---|---|---|
| GET 🔒 | `/api/chat?channel=global\|country` | last 60 messages |
| POST 🔒 | `/api/chat` | `{ channel, body }` (1–500 chars) |

## WebSocket `/ws` 🔒

Connect with the session cookie. The server pushes:

- `{ type: "hello", tick }`
- `{ type: "tick", tick, prices, nextTickAt }`
- `{ type: "trade", resource, price, qty, fee, buyer, seller }`
- `{ type: "chat", channel, message }` (national messages only to that nation's citizens)
- `{ type: "notify" }` — fetch `/api/me` / `/api/notifications`
- `{ type: "members", countryId }`

Actions always go through the REST API; messages sent by the client over the socket are ignored.
