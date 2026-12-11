import { execFileSync } from "node:child_process";

/**
 * Maps Neon/Vercel-managed `DB_DATABASE_URL*` variables to `DATABASE_URL*`
 * before invoking `prisma migrate deploy`.
 *
 * When invoked with `--vercel-only`, exits cleanly unless `VERCEL=1` and a database URL are set.
 */
const vercelOnly = process.argv.includes("--vercel-only");
const rawDatabaseUrl = process.env.DB_DATABASE_URL || process.env.DATABASE_URL;
const rawUnpooledUrl =
  process.env.DB_DATABASE_URL_UNPOOLED ||
  process.env.DATABASE_URL_UNPOOLED ||
  rawDatabaseUrl;

if (vercelOnly && (process.env.VERCEL !== "1" || !rawDatabaseUrl)) {
  process.exit(0);
}

const env = {
  ...process.env,
  DATABASE_URL: rawDatabaseUrl,
  DATABASE_URL_UNPOOLED: rawUnpooledUrl,
};

console.log("[database] Running prisma migrate deploy...");
execFileSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env,
});
