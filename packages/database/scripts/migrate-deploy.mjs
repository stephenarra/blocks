import { execFileSync } from "node:child_process";

/**
 * Strips `channel_binding` from Postgres URLs (unsupported by Prisma 4's engine)
 * before invoking `prisma migrate deploy`.
 *
 * When invoked with `--vercel-only`, exits cleanly unless `VERCEL=1` and `DATABASE_URL` are set.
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

function stripChannelBinding(rawUrl) {
  if (!rawUrl) return rawUrl;
  try {
    const url = new URL(rawUrl);
    url.searchParams.delete("channel_binding");
    return url.toString();
  } catch {
    return rawUrl;
  }
}

const env = {
  ...process.env,
  DATABASE_URL: stripChannelBinding(rawDatabaseUrl),
  DATABASE_URL_UNPOOLED: stripChannelBinding(rawUnpooledUrl),
};

console.log("[database] Running prisma migrate deploy...");
execFileSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env,
});
