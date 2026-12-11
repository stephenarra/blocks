import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { createEmptyEncodedDocument } from "@blocks/core";
import { prisma } from "database";
import { verifyInternalBearerToken } from "@/server/internalAuth";

const modelsBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("list"),
    userId: z.string().min(1),
    scopedModelId: z.string().min(1).nullable().optional(),
  }),
  z.object({
    action: z.literal("create"),
    userId: z.string().min(1),
    scopedModelId: z.string().min(1).nullable().optional(),
    name: z.string().max(64).optional(),
  }),
]);

const modelSelect = {
  id: true,
  name: true,
  published: true,
  createdAt: true,
  updatedAt: true,
} as const;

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

  const parsed = modelsBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request payload" });
  }

  const data = parsed.data;
  if (data.action === "list") {
    if (data.scopedModelId) {
      const found = await prisma.model.findFirst({
        where: { id: data.scopedModelId, authorId: data.userId },
        select: modelSelect,
      });
      return res.status(200).json({ models: found ? [found] : [] });
    }

    const models = await prisma.model.findMany({
      where: { authorId: data.userId },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: modelSelect,
    });
    return res.status(200).json({ models });
  }

  if (data.scopedModelId) {
    return res.status(403).json({
      error:
        "Room-scoped MCP tokens cannot create new models. Use an account-wide MCP token.",
    });
  }

  const model = await prisma.model.create({
    data: {
      name: data.name?.trim() || "Untitled",
      data: createEmptyEncodedDocument(),
      published: false,
      authorId: data.userId,
    },
    select: modelSelect,
  });

  return res.status(201).json({ model });
}
