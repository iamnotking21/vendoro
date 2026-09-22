---
name: run-flipkart
description: Launch and drive the Flipkart MERN app locally (Express API + React production build served same-origin on http://localhost:4000, with a seeded in-memory MongoDB). Use when asked to run, start, serve, or smoke-test the Flipkart app, or to confirm a change works in the real running app.
---

# Run the Flipkart app

The Flipkart MERN app is a single-origin deployment: Express serves the React
production build (`frontend/build`) **and** the `/api/v1` API on one port. Running
it means booting that server with a working database and driving it as a user.

## Prerequisites

- Node deps installed at the repo root (`mongodb-memory-server` is a devDependency — already present).
- `backend/config/config.env` exists with `JWT_SECRET` and `MONGO_URI` set
  (`env.js` fails fast and names any missing var on startup).
- A built frontend at `frontend/build/index.html` (already committed). If missing,
  rebuild it: `npm run build --prefix frontend`.

## Database note (important)

`config.env` sets `MONGO_URI=mongodb://127.0.0.1:27017/flipkart`, but **this machine
has no local mongod running**. So the launcher below boots an **ephemeral in-memory
MongoDB**, seeds it, and runs the real server against it. Data does **not** persist
across restarts. For persistent data, start/point a real MongoDB at that URI and
run `node backend/seeder.js`.

## Run

Launch in the background (boots in-memory Mongo → seeds catalog + admin → starts server):

```bash
node "$(git rev-parse --show-toplevel)/.claude/skills/run-flipkart/launch.js" > /tmp/flipkart.log 2>&1 &

# Wait for readiness (first boot may download the Mongo binary once; allow time):
for i in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4000/api/v1/products)" = "200" ] && { echo "up after ${i}s"; break; }
  sleep 1
done
```

**Ready looks like** these log lines in `/tmp/flipkart.log`:

```
Seeded 14 products across categories.
Server running on http://localhost:4000
Mongoose Connected
```

Override the port with `PORT=5000 node .../launch.js`.

## Verify (drive it, don't just launch it)

```bash
# Storefront shell (React app served by Express):
curl -s http://localhost:4000/ | grep -o '<title>[^<]*</title>'
# → <title>Flipkart MERN | Ecommerce Website</title>

# Catalog API — should report 14 seeded products:
curl -s http://localhost:4000/api/v1/products | grep -o '"productsCount":[0-9]*'
# → "productsCount":14

# Register a user (the path that previously failed with the JWT secret error):
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:4000/api/v1/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@example.com","gender":"male","password":"Password123","avatar":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="}'
# → 201

# Log in as the seeded admin:
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:4000/api/v1/login \
  -H "Content-Type: application/json" -d '{"email":"admin@flipkart.com","password":"admin12345"}'
# → 201
```

Then open **http://localhost:4000** in a browser to see the storefront.

**Seeded admin (support):** `admin@flipkart.com` / `admin12345`
**Seeded customers:** `aarav@flipkart.test` … `kabir@flipkart.test` — all password `Test@1234`
(from `devSeeder.js`, which the launcher also runs; it also seeds a sample customer↔support
chat for Aarav, so `/chat` and `/admin/chat` aren't empty).

### Testing customer ↔ support chat
Use **two sessions** (cookies are per-browser): a normal window logged in as a customer
(`aarav@flipkart.test` / `Test@1234`) at **`/chat`**, and an **incognito** window logged in as
admin (`admin@flipkart.com` / `admin12345`) at **`/admin/chat`**. Messages stream live (SSE) in
both. Presence/typing only show with two *separate* sessions open at once.

## Stop

```bash
# Windows (PowerShell): kill the launcher + the server it spawned
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { \$_.CommandLine -match 'run-flipkart.launch|server\.js' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force }"
```

The in-memory Mongo is torn down automatically when the launcher process exits.

## Gotchas

- **`secretOrPrivateKey must have a value` on register/login** → a **stale server
  process** started before env loading was fixed, OR `JWT_SECRET` missing from
  `config.env`. Kill all node servers (Stop section) and relaunch; `env.js` now
  loads env from an absolute path before any module reads `process.env`.
- **Empty catalog (`productsCount:0`)** → seeding didn't run or hit a different DB.
  The launcher seeds the same in-memory instance it serves; a plain `node server.js`
  against the (closed) local `MONGO_URI` would not be seeded.
- **First launch is slow** → `mongodb-memory-server` downloads the Mongo 6.0.14
  binary once, then caches it.
