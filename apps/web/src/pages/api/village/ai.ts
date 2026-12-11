import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import {
  VillageWorldSchema,
  describeVillageForLLM,
  interpretVillagePrompt,
  parseVillageCommandBatch,
  type VillageCommand,
  type VillageWorld,
} from "@blocks/core";

const RequestSchema = z.object({
  prompt: z.string().min(1).max(800),
  world: VillageWorldSchema,
});

type VillageAiResponse = {
  reply: string;
  commands: VillageCommand[];
  source: "llm" | "local";
};

const ARCHITECT_SYSTEM = `You are the Architect of a calm sunlit miniature village.
Return JSON only, shaped as {"reply": string, "commands": array}.
"reply" is one short, warm sentence a child can understand. Do not mention JSON or commands.
"commands" edit the island using the shapes in the island summary's commandExamples.
Rules:
- gx and gz are integers from 0 through 19.
- A path on water becomes a stone bridge. A path crossing a wall opens a gate.
- Place buildings on meadow or hill, inside landBounds when that exists.
- Prefer a handful of precise commands. Load a preset only when a different island is requested.
- Colors are terracotta, sage, ochre, or harbor. Kinds are cottage, market, mill, or tower.
- Foliage is trees or flowers, and only on open meadow or hill.`;

const readBody = (body: unknown): unknown => {
  if (typeof body !== "string") return body;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
};

const readReply = (payload: unknown): string => {
  if (!payload || typeof payload !== "object" || !("reply" in payload)) return "";
  const reply = (payload as { reply?: unknown }).reply;
  return typeof reply === "string" ? reply.trim() : "";
};

const localPlan = (prompt: string, world: VillageWorld): VillageAiResponse => {
  const plan = interpretVillagePrompt(prompt, world);
  return { reply: plan.reply, commands: plan.commands, source: "local" };
};

const completeWithArchitect = async (
  apiKey: string,
  prompt: string,
  world: VillageWorld
): Promise<VillageAiResponse> => {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.4,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: ARCHITECT_SYSTEM },
        {
          role: "user",
          content: JSON.stringify({
            prompt,
            island: describeVillageForLLM(world),
          }),
        },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Architect request failed (${response.status})`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("Empty architect response");
  }
  const payload = JSON.parse(content) as unknown;
  const batch = parseVillageCommandBatch(payload);
  if (!batch.ok) throw new Error(batch.error);
  if (batch.commands.length > 80) throw new Error("Architect plan was too large");
  const reply = readReply(payload).slice(0, 400);
  if (!reply && batch.commands.length === 0) {
    throw new Error("Architect plan was empty");
  }
  return {
    reply: reply || "A small change for the island.",
    commands: batch.commands,
    source: "llm",
  };
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<VillageAiResponse | { error: string }>
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const raw = readBody(req.body);
  const record =
    raw && typeof raw === "object"
      ? (raw as { prompt?: unknown; world?: unknown })
      : null;
  const prompt = typeof record?.prompt === "string" ? record.prompt.trim() : "";
  const parsed = RequestSchema.safeParse({ prompt, world: record?.world });
  if (!parsed.success) {
    return res.status(400).json({ error: "Say a little something about the island." });
  }

  const { world } = parsed.data;
  const fallback = () => localPlan(parsed.data.prompt, world);
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(200).json(fallback());
  }

  try {
    const plan = await completeWithArchitect(apiKey, parsed.data.prompt, world);
    return res.status(200).json(plan);
  } catch {
    return res.status(200).json(fallback());
  }
}
