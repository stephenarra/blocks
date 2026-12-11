import crypto from "crypto";

export type InternalAuthStatus = "ok" | "unconfigured" | "unauthorized";

export const verifyInternalBearerToken = (
  authHeader: string | undefined,
  expectedSecret: string | undefined
): InternalAuthStatus => {
  const secret = expectedSecret?.trim();
  if (!secret) return "unconfigured";
  if (!authHeader?.startsWith("Bearer ")) return "unauthorized";

  const provided = authHeader.slice("Bearer ".length).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return "unauthorized";

  return crypto.timingSafeEqual(a, b) ? "ok" : "unauthorized";
};
