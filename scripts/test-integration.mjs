// Runs the integration tests on a database of their own, beside the app's: "flawment"
// gets "flawment_test". Tests then never touch the data you work with, and what is
// already there (your projects, a channel's pending messages) cannot change their results.
// Usage: npm run test:integration [-- tests/integration/one.test.ts ...]
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import pg from "pg";

const appUrl = process.env.DATABASE_URL;
if (!appUrl) {
  console.error("DATABASE_URL is not set: run npm run bootstrap first.");
  process.exit(1);
}

const testUrl = new URL(appUrl);
const appName = decodeURIComponent(testUrl.pathname.slice(1));
const testName = appName.endsWith("_test") ? appName : `${appName}_test`;
testUrl.pathname = "/" + encodeURIComponent(testName);

// Created on first use, from a connection to the app's database.
const admin = new pg.Client({ connectionString: appUrl });
await admin.connect();
const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [testName]);
if (!rowCount) {
  await admin.query(`CREATE DATABASE "${testName.replaceAll('"', '""')}"`);
  console.log(`Created the test database ${testName}.`);
}
await admin.end();

// Both: prisma.config.ts prefers DATABASE_URL_UNPOOLED for migrations.
const env = { ...process.env, DATABASE_URL: testUrl.href, DATABASE_URL_UNPOOLED: testUrl.href };

function run(command) {
  // shell: npx is npx.cmd on Windows.
  const { status } = spawnSync(command, { stdio: "inherit", env, shell: true });
  if (status !== 0) process.exit(status ?? 1);
}

const files = process.argv.slice(2);
const tests = files.length ? files : readdirSync("tests/integration").filter((name) => name.endsWith(".test.ts")).map((name) => `tests/integration/${name}`);

run("npx prisma migrate deploy");
console.log(`Running ${tests.length} integration test file(s) on ${testName}.`);
run(`npx tsx --test --test-concurrency=1 ${tests.join(" ")}`);
