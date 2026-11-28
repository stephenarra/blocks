import { execFileSync } from "node:child_process";

/**
 * Strips `channel_binding` from Postgres URLs (unsupported by Prisma 4's engine)
 * before invoking `prisma migrate deploy`.
 *
 * When invoked with `--vercel-only`, exits cleanly unless `VERCEL=1` and `DATABASE_URL` are set.
 */
const vercelOnly = process.argv.includes("--vercel-only");

if (vercelOnly && (process.env.VERCEL !== "1" || !process.env.DATABASE_URL)) {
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
  DATABASE_URL: stripChannelBinding(process.env.DATABASE_URL),
  DATABASE_URL_UNPOOLED: stripChannelBinding(
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
  ),
};

console.log("[database] Running prisma migrate deploy...");
execFileSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env,
});
