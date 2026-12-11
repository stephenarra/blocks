import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUserUpsert = vi.fn();
const mockSessionCreate = vi.fn();

vi.mock("database", () => ({
  prisma: {
    user: {
      upsert: (...args: unknown[]) => mockUserUpsert(...args),
    },
    session: {
      create: (...args: unknown[]) => mockSessionCreate(...args),
    },
  },
}));

import handler from "@/pages/api/auth/dev-login";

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

describe("/api/auth/dev-login", () => {
  const env = process.env as Record<string, string | undefined>;
  const originalNodeEnv = env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
    env.NODE_ENV = "development";
  });

  afterEach(() => {
    env.NODE_ENV = originalNodeEnv;
  });

  it("returns 404 outside development", async () => {
    env.NODE_ENV = "production";
    const req = { method: "POST" } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);
    expect(res.statusCode).toBe(404);
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    const req = { method: "GET" } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);
    expect(res.statusCode).toBe(405);
    expect(res.headers["Allow"]).toBe("POST");
  });

  it("rejects invalid payloads", async () => {
    const req = {
      method: "POST",
      body: { email: "not-an-email" },
    } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);
    expect(res.statusCode).toBe(400);
  });

  it("creates a Prisma session and sets the next-auth cookie in development", async () => {
    mockUserUpsert.mockResolvedValue({
      id: "user_dev_1",
      email: "dev@blocks.local",
      name: "Local Builder",
    });
    mockSessionCreate.mockResolvedValue({ id: "sess_1" });

    const req = { method: "POST", body: {} } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      user: {
        id: "user_dev_1",
        email: "dev@blocks.local",
        name: "Local Builder",
      },
    });
    expect(mockUserUpsert).toHaveBeenCalledWith({
      where: { email: "dev@blocks.local" },
      update: { name: "Local Builder" },
      create: { email: "dev@blocks.local", name: "Local Builder" },
      select: { id: true, email: true, name: true },
    });
    expect(mockSessionCreate).toHaveBeenCalledTimes(1);
    expect(res.headers["Set-Cookie"]).toMatch(
      /^next-auth\.session-token=[0-9a-f-]+; Path=\/; HttpOnly; SameSite=Lax; Expires=/
    );
  });
});
