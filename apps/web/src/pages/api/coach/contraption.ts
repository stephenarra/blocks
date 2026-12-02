import type { NextApiRequest, NextApiResponse } from "next";
import { buildContraptionFromPrompt } from "@blocks/core";

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawPrompt =
    req.method === "POST"
      ? (req.body as { prompt?: unknown } | undefined)?.prompt
      : req.query.prompt;

  const prompt = Array.isArray(rawPrompt)
    ? rawPrompt.join(" ").trim()
    : typeof rawPrompt === "string"
      ? rawPrompt.trim()
      : "";

  if (!prompt) {
    return res.status(400).json({ error: "Missing required `prompt` string" });
  }

  const result = buildContraptionFromPrompt(prompt);
  return res.status(200).json({
    title: result.title,
    summary: result.summary,
    theme: result.theme,
    commands: result.commands,
    diagnostics: result.diagnostics,
  });
}
