import crypto from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { decodeSceneState } from "@blocks/core";
import { prisma } from "database";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb",
    },
  },
};

const putBodySchema = z.object({
  data: z.string().min(1),
});

const verifyBearerToken = (
  authHeader: string | undefined,
  expectedSecret: string | undefined
): "ok" | "unconfigured" | "unauthorized" => {
  if (!expectedSecret) return "unconfigured";
  if (!authHeader?.startsWith("Bearer ")) return "unauthorized";

  const provided = authHeader.slice("Bearer ".length);
  const a = Buffer.from(provided);
  const b = Buffer.from(expectedSecret);
  if (a.length !== b.length) return "unauthorized";

  return crypto.timingSafeEqual(a, b) ? "ok" : "unauthorized";
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const auth = verifyBearerToken(
    req.headers.authorization,
    process.env.SYNC_API_SECRET
  );

  if (auth === "unconfigured") {
    return res.status(503).json({ error: "Sync API is not configured" });
  }
  if (auth === "unauthorized") {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const id = req.query.id;
  if (typeof id !== "string" || !id) {
    return res.status(400).json({ error: "Invalid model id" });
  }

  if (req.method === "GET") {
    const model = await prisma.model.findUnique({
      where: { id },
      select: { data: true },
    });
    if (!model) {
      return res.status(404).json({ error: "Model not found" });
    }
    return res.status(200).json({ data: model.data });
  }

  if (req.method === "PUT") {
    const parsed = putBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid snapshot payload" });
    }

    try {
      decodeSceneState(parsed.data.data);
    } catch {
      return res.status(400).json({ error: "Corrupt Yjs snapshot data" });
    }

    const existing = await prisma.model.findUnique({
      where: { id },
      select: { id: true, data: true },
    });
    if (!existing) {
      return res.status(404).json({ error: "Model not found" });
    }

    if (existing.data !== parsed.data.data) {
      await prisma.model.update({
        where: { id },
        data: { data: parsed.data.data },
        select: { id: true },
      });
      console.log(
        `[snapshot] Saved model ${id} (${parsed.data.data.length}B)`
      );
    }

    return res.status(200).json({ ok: true });
  }

  res.setHeader("Allow", "GET, PUT");
  return res.status(405).json({ error: "Method not allowed" });
}
