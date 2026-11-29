import crypto from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { prisma } from "database";

const DEV_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const devLoginBodySchema = z
  .object({
    email: z.string().email().optional(),
    name: z.string().trim().min(1).max(60).optional(),
  })
  .optional();

/**
 * Local development-only instant login endpoint.
 *
 * Upserts a local dev user, creates a real Prisma Session row, and sets the
 * standard `next-auth.session-token` cookie so NextAuth's PrismaAdapter treats
 * the session identically to production — with zero Google OAuth or NEXTAUTH_URL
 * port coupling.
 *
 * Strictly disabled (HTTP 404) outside `NODE_ENV === "development"`.
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (process.env.NODE_ENV !== "development") {
    return res.status(404).json({ error: "Not found" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const parsed = devLoginBodySchema.safeParse(
    req.body && typeof req.body === "object" ? req.body : undefined
  );
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid dev login payload" });
  }

  const email = parsed.data?.email ?? "dev@blocks.local";
  const name = parsed.data?.name ?? "Local Builder";

  const user = await prisma.user.upsert({
    where: { email },
    update: { name },
    create: { email, name },
    select: { id: true, email: true, name: true },
  });

  const sessionToken = crypto.randomUUID();
  const expires = new Date(Date.now() + DEV_SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      userId: user.id,
      sessionToken,
      expires,
    },
  });

  res.setHeader(
    "Set-Cookie",
    `next-auth.session-token=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}`
  );

  return res.status(200).json({ ok: true, user });
}
