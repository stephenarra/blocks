import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyEncodedDocument } from "@blocks/core";

const mockFindUnique = vi.fn();
const mockUpdate = vi.fn();

vi.mock("database", () => ({
  prisma: {
    model: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
    },
  },
}));

import handler from "@/pages/api/internal/models/[id]/snapshot";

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

describe("/api/internal/models/[id]/snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SYNC_API_SECRET = "test-secret";
  });

  it("rejects unauthorized requests", async () => {
    const req = {
      method: "GET",
      query: { id: "m1" },
      headers: { authorization: "Bearer wrong" },
    } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);
    expect(res.statusCode).toBe(401);
  });

  it("returns model snapshot on authorized GET", async () => {
    const data = createEmptyEncodedDocument();
    mockFindUnique.mockResolvedValue({ data });

    const req = {
      method: "GET",
      query: { id: "m1" },
      headers: { authorization: "Bearer test-secret" },
    } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ data });
  });

  it("updates model snapshot on authorized PUT", async () => {
    const data = createEmptyEncodedDocument();
    mockFindUnique.mockResolvedValue({ id: "m1", data: "old" });
    mockUpdate.mockResolvedValue({ id: "m1", data });

    const req = {
      method: "PUT",
      query: { id: "m1" },
      headers: { authorization: "Bearer test-secret" },
      body: { data },
    } as unknown as NextApiRequest;
    const res = createMockRes();

    await handler(req, res as unknown as NextApiResponse);
    expect(res.statusCode).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { data },
      select: { id: true },
    });
  });
});
