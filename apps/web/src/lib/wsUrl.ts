import { env } from "@/env.mjs";

export const getWsHttpBaseUrl = (): string | null => {
  const raw = env.NEXT_PUBLIC_WS_SERVER || "ws://localhost:4444";
  try {
    const parsed = new URL(raw);
    const protocol = parsed.protocol === "wss:" ? "https:" : "http:";
    return `${protocol}//${parsed.host}`;
  } catch {
    return null;
  }
};

export const getMcpEndpointUrl = (roomId?: string): string | null => {
  const httpBase = getWsHttpBaseUrl();
  if (!httpBase) return null;
  if (roomId) {
    return `${httpBase}/${encodeURIComponent(roomId)}/mcp`;
  }
  return `${httpBase}/mcp`;
};
