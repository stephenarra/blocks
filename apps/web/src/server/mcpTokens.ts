import crypto from "crypto";

export const MCP_TOKEN_PREFIX = "blk_";
export const MAX_MCP_TOKENS_PER_USER = 25;

export const hashMcpToken = (rawToken: string): string =>
  crypto.createHash("sha256").update(rawToken).digest("hex");

export const generateMcpToken = (): {
  rawToken: string;
  tokenHash: string;
  prefix: string;
} => {
  const rawToken = `${MCP_TOKEN_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  const prefix = rawToken.slice(0, 12);
  const tokenHash = hashMcpToken(rawToken);
  return { rawToken, tokenHash, prefix };
};
