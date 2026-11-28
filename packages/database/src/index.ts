import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";

/**
 * Normalizes Neon / Vercel-managed Postgres URLs for Prisma 4 compatibility:
 * - Strips `channel_binding` (unsupported by Prisma 4's query engine)
 * - Adds `pgbouncer=true` and `connect_timeout=15` for Neon `-pooler` hosts
 */
function normalizeDatabaseUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return rawUrl;
  try {
    const url = new URL(rawUrl);
    url.searchParams.delete("channel_binding");
    if (url.hostname.includes("-pooler.")) {
      if (!url.searchParams.has("pgbouncer")) {
        url.searchParams.set("pgbouncer", "true");
      }
      if (!url.searchParams.has("connect_timeout")) {
        url.searchParams.set("connect_timeout", "15");
      }
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

const databaseUrl = normalizeDatabaseUrl(
  process.env.DB_DATABASE_URL || process.env.DATABASE_URL
);

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
    log:
      process.env.NODE_ENV === "development"
        ? ["query", "error", "warn"]
        : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
