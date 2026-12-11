import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockDeep } from "vitest-mock-extended";
import type { Session } from "next-auth";
import type { PrismaClient } from "database";

const mockMcpTokenFindUnique = vi.fn();
const mockMcpTokenUpdate = vi.fn();
const mockModelFindUnique = vi.fn();
const mockModelFindFirst = vi.fn();
const mockModelFindMany = vi.fn();
const mockModelCreate = vi.fn();

vi.mock("database", () => ({
  prisma: {
    mcpToken: {
      findUnique: (...args: unknown[]) => mockMcpTokenFindUnique(...args),
      update: (...args: unknown[]) => mockMcpTokenUpdate(...args),
    },
    model: {
      findUnique: (...args: unknown[]) => mockModelFindUnique(...args),
      findFirst: (...args: unknown[]) => mockModelFindFirst(...args),
      findMany: (...args: unknown[]) => mockModelFindMany(...args),
      create: (...args: unknown[]) => mockModelCreate(...args),
    },
  },
}));

import { appRouter } from "@/server/api/root";
import { createInnerTRPCContext } from "@/server/api/trpc";
import { hashMcpToken, MAX_MCP_TOKENS_PER_USER } from "@/server/mcpTokens";
import authorizeHandler from "@/pages/api/internal/mcp/authorize";
import modelsHandler from "@/pages/api/internal/mcp/models";

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(data: unknown) {
      res.body = data;
      return res;
    },
    setHeader(key: string, value: string) {
      res.headers[key] = value;
      return res;
    },
  };
  return res;
};

const makeSession = (userId: string, name = "Alice"): Session => ({
  expires: new Date(Date.now() + 3600_000).toISOString(),
  user: { id: userId, name },
});

describe("mcpToken tRPC router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated callers", async () => {
    const ctx = createInnerTRPCContext({ session: null });
    const caller = appRouter.createCaller(ctx);

    await expect(caller.mcpToken.list()).rejects.toThrowError();
    await expect(
      caller.mcpToken.create({ name: "My Key" })
    ).rejects.toThrowError();
    await expect(
      caller.mcpToken.revoke({ id: "tok_1" })
    ).rejects.toThrowError();
  });

  it("creates an account-wide blk_ token, hashes it, and omits tokenHash from returned record", async () => {
    const prisma = mockDeep<PrismaClient>();
    const caller = appRouter.createCaller(
      createInnerTRPCContext({ session: makeSession("user_1"), prisma })
    );

    prisma.mcpToken.count.mockResolvedValue(0);
    prisma.mcpToken.create.mockImplementation((async (args: {
      data: {
        name: string;
        prefix: string;
        tokenHash: string;
        userId: string;
        modelId: string | null;
        expiresAt: Date | null;
      };
    }) => ({
      id: "tok_1",
      name: args.data.name,
      prefix: args.data.prefix,
      modelId: args.data.modelId,
      model: null,
      lastUsedAt: null,
      expiresAt: args.data.expiresAt,
      createdAt: new Date("2026-12-09T00:00:00Z"),
    })) as unknown as typeof prisma.mcpToken.create);

    const created = await caller.mcpToken.create({
      name: "Cursor Laptop",
      expiresInDays: 30,
    });

    expect(created.token).toMatch(/^blk_[A-Za-z0-9_-]+$/);
    expect(created.record.prefix).toBe(created.token.slice(0, 12));
    expect(created.record.modelId).toBeNull();
    expect("tokenHash" in created.record).toBe(false);

    const createCall = prisma.mcpToken.create.mock.calls[0]![0];
    expect(createCall.data.tokenHash).toBe(hashMcpToken(created.token));
    expect(createCall.data.tokenHash).not.toBe(created.token);
    expect(createCall.data.expiresAt).toBeInstanceOf(Date);
    expect(createCall.select).not.toHaveProperty("tokenHash");
  });

  it("enforces model ownership for scoped keys and the 25-key per-user cap", async () => {
    const prisma = mockDeep<PrismaClient>();
    const caller = appRouter.createCaller(
      createInnerTRPCContext({ session: makeSession("user_1"), prisma })
    );

    prisma.model.findUnique.mockResolvedValueOnce(null);
    await expect(
      caller.mcpToken.create({ name: "Missing", modelId: "m_missing" })
    ).rejects.toThrowError(/not found/i);

    prisma.model.findUnique.mockResolvedValueOnce({
      id: "m_other",
      authorId: "user_2",
    } as never);
    await expect(
      caller.mcpToken.create({ name: "Stolen", modelId: "m_other" })
    ).rejects.toThrowError(/owner/i);

    prisma.model.findUnique.mockResolvedValueOnce({
      id: "m_own",
      authorId: "user_1",
    } as never);
    prisma.mcpToken.count.mockResolvedValueOnce(MAX_MCP_TOKENS_PER_USER);
    await expect(
      caller.mcpToken.create({ name: "Too Many", modelId: "m_own" })
    ).rejects.toThrowError(/Maximum/i);

    prisma.model.findUnique.mockResolvedValueOnce({
      id: "m_own",
      authorId: "user_1",
    } as never);
    prisma.mcpToken.count.mockResolvedValueOnce(2);
    prisma.mcpToken.create.mockResolvedValueOnce({
      id: "tok_scoped",
      name: "Room Bot",
      prefix: "blk_12345678",
      modelId: "m_own",
      model: { id: "m_own", name: "Spaceship" },
      lastUsedAt: null,
      expiresAt: null,
      createdAt: new Date(),
    } as never);

    const res = await caller.mcpToken.create({
      name: "Room Bot",
      modelId: "m_own",
    });
    expect(res.record.modelId).toBe("m_own");
  });

  it("lists user keys without tokenHash and enforces ownership on revoke", async () => {
    const prisma = mockDeep<PrismaClient>();
    const caller = appRouter.createCaller(
      createInnerTRPCContext({ session: makeSession("user_1"), prisma })
    );

    prisma.mcpToken.findMany.mockResolvedValueOnce([]);
    await caller.mcpToken.list({ modelId: "m_1" });
    const findManyArg = prisma.mcpToken.findMany.mock.calls[0]![0];
    expect(findManyArg?.where).toEqual({
      userId: "user_1",
      OR: [{ modelId: "m_1" }, { modelId: null }],
    });
    expect(findManyArg?.select).not.toHaveProperty("tokenHash");

    prisma.mcpToken.findUnique.mockResolvedValueOnce(null);
    await expect(
      caller.mcpToken.revoke({ id: "missing" })
    ).rejects.toThrowError(/not found/i);

    prisma.mcpToken.findUnique.mockResolvedValueOnce({
      id: "tok_other",
      userId: "user_2",
    } as never);
    await expect(
      caller.mcpToken.revoke({ id: "tok_other" })
    ).rejects.toThrowError(/owner/i);

    prisma.mcpToken.findUnique.mockResolvedValueOnce({
      id: "tok_mine",
      userId: "user_1",
    } as never);
    prisma.mcpToken.delete.mockResolvedValueOnce({ id: "tok_mine" } as never);
    const revoked = await caller.mcpToken.revoke({ id: "tok_mine" });
    expect(revoked).toEqual({ id: "tok_mine" });
    expect(prisma.mcpToken.delete).toHaveBeenCalledWith({
      where: { id: "tok_mine" },
    });
  });
});

describe("/api/internal/mcp/authorize", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SYNC_API_SECRET = "sync-secret";
  });

  it("rejects non-POST, unconfigured secret, and bad bearer auth", async () => {
    const getRes = createMockRes();
    await authorizeHandler(
      { method: "GET", headers: {} } as unknown as NextApiRequest,
      getRes as unknown as NextApiResponse
    );
    expect(getRes.statusCode).toBe(405);

    const badAuthRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
        body: {},
      } as unknown as NextApiRequest,
      badAuthRes as unknown as NextApiResponse
    );
    expect(badAuthRes.statusCode).toBe(401);

    delete process.env.SYNC_API_SECRET;
    const unconfiguredRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: {},
        body: {},
      } as unknown as NextApiRequest,
      unconfiguredRes as unknown as NextApiResponse
    );
    expect(unconfiguredRes.statusCode).toBe(503);
  });

  it("rejects unknown or expired MCP tokens with 401", async () => {
    mockMcpTokenFindUnique.mockResolvedValueOnce(null);
    const missingRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: "blk_unknown", access: "none" },
      } as unknown as NextApiRequest,
      missingRes as unknown as NextApiResponse
    );
    expect(missingRes.statusCode).toBe(401);

    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_exp",
      name: "Expired",
      userId: "u1",
      modelId: null,
      expiresAt: new Date(Date.now() - 10_000),
      lastUsedAt: null,
      user: { id: "u1", name: "Alice" },
    });
    const expRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: "blk_expired", access: "none" },
      } as unknown as NextApiRequest,
      expRes as unknown as NextApiResponse
    );
    expect(expRes.statusCode).toBe(401);
  });

  it("enforces owner write, published reader, private denial, room scoping, and lastUsedAt throttling", async () => {
    const rawToken = "blk_valid_token";
    const recent = new Date(Date.now() - 5_000);
    const stale = new Date(Date.now() - 120_000);

    // Owner read & write -> 200 owner, updates stale lastUsedAt
    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_1",
      name: "Key 1",
      userId: "owner_1",
      modelId: null,
      expiresAt: null,
      lastUsedAt: stale,
      user: { id: "owner_1", name: "Alice" },
    });
    mockModelFindUnique.mockResolvedValueOnce({
      id: "m_1",
      name: "Rocket",
      authorId: "owner_1",
      published: false,
    });
    mockMcpTokenUpdate.mockResolvedValueOnce({});

    const ownerWriteRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: rawToken, roomId: "m_1", access: "write" },
      } as unknown as NextApiRequest,
      ownerWriteRes as unknown as NextApiResponse
    );
    expect(ownerWriteRes.statusCode).toBe(200);
    expect(ownerWriteRes.body).toEqual({
      ok: true,
      principal: {
        tokenId: "tok_1",
        tokenName: "Key 1",
        userId: "owner_1",
        userName: "Alice",
        scopedModelId: null,
        role: "owner",
      },
    });
    expect(mockMcpTokenUpdate).toHaveBeenCalledTimes(1);

    // Non-owner read on published model -> 200 reader, skips recent lastUsedAt update
    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_2",
      name: "Reader Key",
      userId: "user_2",
      modelId: null,
      expiresAt: null,
      lastUsedAt: recent,
      user: { id: "user_2", name: "Bob" },
    });
    mockModelFindUnique.mockResolvedValueOnce({
      id: "m_pub",
      name: "Public Model",
      authorId: "owner_1",
      published: true,
    });

    const pubReadRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: rawToken, roomId: "m_pub", access: "read" },
      } as unknown as NextApiRequest,
      pubReadRes as unknown as NextApiResponse
    );
    expect(pubReadRes.statusCode).toBe(200);
    expect(
      (pubReadRes.body as { principal: { role: string } }).principal.role
    ).toBe("reader");
    expect(mockMcpTokenUpdate).toHaveBeenCalledTimes(1);

    // Non-owner write on published model -> 403
    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_2",
      name: "Reader Key",
      userId: "user_2",
      modelId: null,
      expiresAt: null,
      lastUsedAt: recent,
      user: { id: "user_2", name: "Bob" },
    });
    mockModelFindUnique.mockResolvedValueOnce({
      id: "m_pub",
      name: "Public Model",
      authorId: "owner_1",
      published: true,
    });

    const pubWriteRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: rawToken, roomId: "m_pub", access: "write" },
      } as unknown as NextApiRequest,
      pubWriteRes as unknown as NextApiResponse
    );
    expect(pubWriteRes.statusCode).toBe(403);

    // Non-owner read on private model -> 403
    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_2",
      name: "Reader Key",
      userId: "user_2",
      modelId: null,
      expiresAt: null,
      lastUsedAt: recent,
      user: { id: "user_2", name: "Bob" },
    });
    mockModelFindUnique.mockResolvedValueOnce({
      id: "m_priv",
      name: "Private Model",
      authorId: "owner_1",
      published: false,
    });

    const privReadRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: rawToken, roomId: "m_priv", access: "read" },
      } as unknown as NextApiRequest,
      privReadRes as unknown as NextApiResponse
    );
    expect(privReadRes.statusCode).toBe(403);

    // Missing model -> 404
    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_1",
      name: "Key 1",
      userId: "owner_1",
      modelId: null,
      expiresAt: null,
      lastUsedAt: recent,
      user: { id: "owner_1", name: "Alice" },
    });
    mockModelFindUnique.mockResolvedValueOnce(null);

    const notFoundRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: rawToken, roomId: "m_404", access: "read" },
      } as unknown as NextApiRequest,
      notFoundRes as unknown as NextApiResponse
    );
    expect(notFoundRes.statusCode).toBe(404);

    // Scoped token mismatch -> 403
    mockMcpTokenFindUnique.mockResolvedValueOnce({
      id: "tok_scoped",
      name: "Scoped",
      userId: "owner_1",
      modelId: "m_only",
      expiresAt: null,
      lastUsedAt: recent,
      user: { id: "owner_1", name: "Alice" },
    });

    const scopedRes = createMockRes();
    await authorizeHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { token: rawToken, roomId: "m_other", access: "read" },
      } as unknown as NextApiRequest,
      scopedRes as unknown as NextApiResponse
    );
    expect(scopedRes.statusCode).toBe(403);
  });
});

describe("/api/internal/mcp/models", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SYNC_API_SECRET = "sync-secret";
  });

  it("lists account models or scoped model and enforces account-wide scope for create", async () => {
    const unauthRes = createMockRes();
    await modelsHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
        body: { action: "list", userId: "u1" },
      } as unknown as NextApiRequest,
      unauthRes as unknown as NextApiResponse
    );
    expect(unauthRes.statusCode).toBe(401);

    mockModelFindMany.mockResolvedValueOnce([
      { id: "m1", name: "Car", published: false },
    ]);
    const listRes = createMockRes();
    await modelsHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { action: "list", userId: "u1", scopedModelId: null },
      } as unknown as NextApiRequest,
      listRes as unknown as NextApiResponse
    );
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).toEqual({
      models: [{ id: "m1", name: "Car", published: false }],
    });

    mockModelFindFirst.mockResolvedValueOnce({
      id: "m_scoped",
      name: "Scoped",
      published: false,
    });
    const scopedListRes = createMockRes();
    await modelsHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: { action: "list", userId: "u1", scopedModelId: "m_scoped" },
      } as unknown as NextApiRequest,
      scopedListRes as unknown as NextApiResponse
    );
    expect(scopedListRes.statusCode).toBe(200);
    expect(scopedListRes.body).toEqual({
      models: [{ id: "m_scoped", name: "Scoped", published: false }],
    });

    const scopedCreateRes = createMockRes();
    await modelsHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: {
          action: "create",
          userId: "u1",
          scopedModelId: "m_scoped",
          name: "New",
        },
      } as unknown as NextApiRequest,
      scopedCreateRes as unknown as NextApiResponse
    );
    expect(scopedCreateRes.statusCode).toBe(403);

    mockModelCreate.mockResolvedValueOnce({
      id: "m_new",
      name: "AI Rocket",
      published: false,
    });
    const createRes = createMockRes();
    await modelsHandler(
      {
        method: "POST",
        headers: { authorization: "Bearer sync-secret" },
        body: {
          action: "create",
          userId: "u1",
          scopedModelId: null,
          name: "AI Rocket",
        },
      } as unknown as NextApiRequest,
      createRes as unknown as NextApiResponse
    );
    expect(createRes.statusCode).toBe(201);
    expect(createRes.body).toEqual({
      model: { id: "m_new", name: "AI Rocket", published: false },
    });
  });
});
