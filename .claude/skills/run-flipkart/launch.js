// Flipkart local launcher.
//
// Why this exists: the app's config.env points MONGO_URI at a local mongod
// (127.0.0.1:27017), but this machine has no MongoDB running/installed. Rather
// than require a DB install, this boots an ephemeral in-memory MongoDB
// (mongodb-memory-server, already a devDependency), seeds it with the project's
// own backend/seeder.js, then starts the real server serving the React
// production build on a single origin (http://localhost:4000).
//
// Everything is the project's real code — only MONGO_URI is overridden to point
// at the in-memory instance. dotenv (backend/config/env.js) does NOT override an
// env var already set in process.env, so our MONGO_URI wins while JWT_SECRET and
// the rest still load from backend/config/config.env.
//
// NOTE: the database is in-memory and EPHEMERAL — all data (seeded catalog and
// any accounts you register) is lost when this process stops. For persistent
// data, install/point MONGO_URI at a real MongoDB and run `node backend/seeder.js`.
const path = require('path');
const { spawnSync } = require('child_process');

// This file lives at <ROOT>/.claude/skills/run-flipkart/launch.js
const ROOT = path.resolve(__dirname, '..', '..', '..');
process.chdir(ROOT);

const { MongoMemoryServer } = require(path.join(ROOT, 'node_modules', 'mongodb-memory-server'));

(async () => {
  const mem = await MongoMemoryServer.create({
    instance: { dbName: 'flipkart' },
    binary: { version: '6.0.14' },
  });
  const uri = mem.getUri('flipkart');
  console.log('[launcher] in-memory MongoDB ready');

  // 1) Seed via the project's real seeder, pointed at the in-memory instance.
  console.log('[launcher] seeding catalog + admin (admin@flipkart.com / admin12345)...');
  const seed = spawnSync(process.execPath, [path.join(ROOT, 'backend', 'seeder.js')], {
    cwd: ROOT,
    env: { ...process.env, MONGO_URI: uri, NODE_ENV: 'development' },
    stdio: 'inherit',
  });
  if (seed.status !== 0) {
    console.error('[launcher] seeding failed, aborting');
    process.exit(1);
  }

  // 1b) Seed DEV FIXTURES on top: customers (<name>@flipkart.test / Test@1234), their
  // carts/orders/returns, AND a sample customer<->support chat (so /chat and /admin/chat
  // have something to show out of the box). Non-fatal — if it fails, the catalog + admin
  // are still usable.
  console.log('[launcher] seeding dev fixtures (customers @flipkart.test / Test@1234 + a sample chat)...');
  const devseed = spawnSync(process.execPath, [path.join(ROOT, 'backend', 'devSeeder.js')], {
    cwd: ROOT,
    env: { ...process.env, MONGO_URI: uri, NODE_ENV: 'development' },
    stdio: 'inherit',
  });
  if (devseed.status !== 0) {
    console.error('[launcher] dev fixture seeding failed (continuing; catalog + admin still available)');
  }

  // 2) Start the server against the same DB, serving frontend/build (NODE_ENV=production).
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'production';
  process.env.PORT = process.env.PORT || '4000';
  console.log('[launcher] starting server on http://localhost:' + process.env.PORT);
  require(path.join(ROOT, 'server.js'));
})().catch((e) => {
  console.error('[launcher] failed:', e);
  process.exit(1);
});
