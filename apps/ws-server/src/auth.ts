export interface McpAuthEnv {
  MCP_API_TOKEN?: string;
  SYNC_API_SECRET?: string;
  WEB_APP_URL?: string;
}

export type McpPrincipal =
  | {
      kind: "admin";
      tokenName: string;
      userId: null;
      userName: null;
      scopedModelId: null;
      role: "admin";
    }
  | {
      kind: "user";
      tokenId: string;
      tokenName: string;
      userId: string;
      userName: string | null;
      scopedModelId: string | null;
      role: "user" | "owner" | "reader";
    };

export type McpAuthResult =
  | {
      ok: true;
      principal: McpPrincipal;
      rawToken: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      response: Response;
    };

export const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, X-Blocks-Room-Id",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const textEncoder = new TextEncoder();

export const constantTimeEqual = (a: string, b: string): boolean => {
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  const len = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
};

export const extractBearerToken = (request: Request): string | null => {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return null;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match?.[1]) {
    const token = match[1].trim();
    if (token) return token;
  }

  return null;
};

const jsonErrorResponse = (
  status: number,
  error: string,
  extraHeaders: Record<string, string> = {}
): Response =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...MCP_CORS_HEADERS,
      ...extraHeaders,
    },
  });

export const verifyInternalSyncAuth = (
  request: Request,
  env: McpAuthEnv
): Response | null => {
  const expected = env.SYNC_API_SECRET?.trim();
  if (!expected) {
    return jsonErrorResponse(503, "Sync API secret is not configured");
  }

  const provided = extractBearerToken(request);
  if (!provided || !constantTimeEqual(provided, expected)) {
    return jsonErrorResponse(401, "Unauthorized", {
      "WWW-Authenticate": 'Bearer realm="blocks-internal"',
    });
  }

  return null;
};

export const authorizeMcpRequest = async (
  request: Request,
  env: McpAuthEnv,
  options: { roomId?: string | null; access?: "none" | "read" | "write" } = {}
): Promise<McpAuthResult> => {
  const adminToken = env.MCP_API_TOKEN?.trim() || "";
  const webAppUrl = env.WEB_APP_URL?.trim().replace(/\/$/, "") || "";
  const syncSecret = env.SYNC_API_SECRET?.trim() || "";

  const canVerifyUserTokens = Boolean(webAppUrl && syncSecret);
  if (!adminToken && !canVerifyUserTokens) {
    const error = "MCP authentication is not configured";
    return {
      ok: false,
      status: 503,
      error,
      response: jsonErrorResponse(503, error),
    };
  }

  const token = extractBearerToken(request);
  if (!token) {
    const error = "Unauthorized";
    return {
      ok: false,
      status: 401,
      error,
      response: jsonErrorResponse(401, error, {
        "WWW-Authenticate": 'Bearer realm="blocks-mcp"',
      }),
    };
  }

  if (adminToken && constantTimeEqual(token, adminToken)) {
    return {
      ok: true,
      rawToken: token,
      principal: {
        kind: "admin",
        tokenName: "Admin Token",
        userId: null,
        userName: null,
        scopedModelId: null,
        role: "admin",
      },
    };
  }

  if (!canVerifyUserTokens) {
    const error = "Unauthorized";
    return {
      ok: false,
      status: 401,
      error,
      response: jsonErrorResponse(401, error, {
        "WWW-Authenticate": 'Bearer realm="blocks-mcp"',
      }),
    };
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(`${webAppUrl}/api/internal/mcp/authorize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${syncSecret}`,
      },
      body: JSON.stringify({
        token,
        roomId: options.roomId ?? null,
        access: options.access ?? "none",
      }),
    });
  } catch {
    const error = "Failed to verify MCP token";
    return {
      ok: false,
      status: 502,
      error,
      response: jsonErrorResponse(502, error),
    };
  }

  let body: {
    ok?: boolean;
    error?: string;
    principal?: {
      tokenId: string;
      tokenName: string;
      userId: string;
      userName: string | null;
      scopedModelId: string | null;
      role: "user" | "owner" | "reader";
    };
  } = {};
  try {
    body = (await upstreamRes.json()) as typeof body;
  } catch {
    body = {};
  }

  if (upstreamRes.ok && body.ok && body.principal) {
    return {
      ok: true,
      rawToken: token,
      principal: {
        kind: "user",
        ...body.principal,
      },
    };
  }

  if (upstreamRes.status === 401) {
    const error = body.error || "Invalid or expired MCP token";
    return {
      ok: false,
      status: 401,
      error,
      response: jsonErrorResponse(401, error, {
        "WWW-Authenticate": 'Bearer realm="blocks-mcp"',
      }),
    };
  }

  if (upstreamRes.status === 403 || upstreamRes.status === 404) {
    const error =
      body.error ||
      (upstreamRes.status === 404 ? "Model not found" : "Forbidden");
    return {
      ok: false,
      status: upstreamRes.status,
      error,
      response: jsonErrorResponse(upstreamRes.status, error),
    };
  }

  const error = "Failed to verify MCP token";
  return {
    ok: false,
    status: 502,
    error,
    response: jsonErrorResponse(502, error),
  };
};
