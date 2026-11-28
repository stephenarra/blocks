import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "database";

function getSafeHost(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).host;
  } catch {
    return "invalid-url";
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const dbEnvSource = process.env.DB_DATABASE_URL
    ? "DB_DATABASE_URL"
    : process.env.DATABASE_URL
    ? "DATABASE_URL"
    : null;
  const rawDbUrl = process.env.DB_DATABASE_URL || process.env.DATABASE_URL;
  const dbHost = getSafeHost(rawDbUrl);

  let dbOk = false;
  let dbError: string | null = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
  } catch (err) {
    dbError = err instanceof Error ? err.message : "Database query failed";
  }

  const status = dbOk ? 200 : 503;
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json({
    ok: dbOk,
    db: {
      ok: dbOk,
      source: dbEnvSource,
      host: dbHost,
      ...(dbError ? { error: dbError } : {}),
    },
    wsServerHost: getSafeHost(process.env.NEXT_PUBLIC_WS_SERVER),
    syncApiConfigured: Boolean(process.env.SYNC_API_SECRET),
  });
}
