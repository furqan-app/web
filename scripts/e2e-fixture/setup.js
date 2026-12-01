const { execSync } = require("child_process");
const mysql = require("mysql2/promise");

// Resets the dedicated e2e-only app database (compose.e2e.yml) and seeds the
// test user (ADR 0022). Safe to run destructively — this container is disposable
// and separate from the developer's dev DB in compose.yml. Quran content loads
// from committed static JSON under public/quran/.

function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    throw new Error(`${name} is not set. Run via \`npm run e2e:setup\` (loads .env.e2e).`);
  }
  return v;
}

function parseConnection(url) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}

async function main() {
  const appUrl = requireEnv("APP_DATABASE_URL");

  console.log("[1/1] Resetting e2e app schema and seeding test user…");
  execSync(
    "npx prisma db push --force-reset --skip-generate --schema prisma/app/schema.prisma",
    { stdio: "inherit" },
  );

  const appConn = await mysql.createConnection(parseConnection(appUrl));
  try {
    await appConn.query(
      "INSERT INTO users (id, name, email, created_at, updated_at) VALUES (1, 'E2E Test User', 'e2e@test.local', NOW(), NOW()) ON DUPLICATE KEY UPDATE id=id",
    );
  } finally {
    await appConn.end();
  }

  console.log("\n✓ e2e app database ready.");
}

main().catch((e) => {
  console.error("\ne2e setup failed:", e.message);
  process.exit(1);
});
