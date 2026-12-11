import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { prisma } from "database";
import { verifyInternalBearerToken } from "@/server/internalAuth";
import { hashMcpToken } from "@/server/mcpTokens";

const authorizeBodySchema = z.object({
  token: z.string().min(1),
  roomId: z.string().min(1).nullable().optional(),
  access: z.enum(["none", "read", "write"]).default("none"),
});

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = verifyInternalBearerToken(
    req.headers.authorization,
    process.env.SYNC_API_SECRET
  );
  if (auth === "unconfigured") {
    return res.status(503).json({ error: "Sync API is not configured" });
  }
  if (auth === "unauthorized") {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const parsed = authorizeBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ ok: false, error: "Invalid authorization payload" });
  }

  const { token, roomId, access } = parsed.data;
  const tokenHash = hashMcpToken(token);

  const mcpToken = await prisma.mcpToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
  });

  if (
    !mcpToken ||
    (mcpToken.expiresAt && mcpToken.expiresAt.getTime() <= Date.now())
  ) {
    return res
      .status(401)
      .json({ ok: false, error: "Invalid or expired MCP token" });
  }

  let role: "user" | "owner" | "reader" = "user";

  if (roomId && access !== "none") {
    if (mcpToken.modelId && mcpToken.modelId !== roomId) {
      return res.status(403).json({
        ok: false,
        error: "This MCP token is scoped to a different model",
      });
    }

    const model = await prisma.model.findUnique({
      where: { id: roomId },
      select: { id: true, name: true, authorId: true, published: true },
    });
    if (!model) {
      return res.status(404).json({ ok: false, error: "Model not found" });
    }

    const isOwner = model.authorId === mcpToken.userId;
    if (access === "write" && !isOwner) {
      return res.status(403).json({
        ok: false,
        error: "Only the model owner can edit this room",
      });
    }
    if (access === "read" && !isOwner && !model.published) {
      return res.status(403).json({
        ok: false,
        error: "You do not have access to this private model",
      });
    }

    role = isOwner ? "owner" : "reader";
  }

  if (
    !mcpToken.lastUsedAt ||
    Date.now() - mcpToken.lastUsedAt.getTime() > 60_000
  ) {
    try {
      await prisma.mcpToken.update({
        where: { id: mcpToken.id },
        data: { lastUsedAt: new Date() },
      });
    } catch {
      // Non-fatal usage timestamp update
    }
  }

  return res.status(200).json({
    ok: true,
    principal: {
      tokenId: mcpToken.id,
      tokenName: mcpToken.name,
      userId: mcpToken.userId,
      userName: mcpToken.user.name ?? null,
      scopedModelId: mcpToken.modelId ?? null,
      role,
    },
  });
}
