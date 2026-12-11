import { expect, it, describe, vi } from "vitest";
import { mockDeep } from "vitest-mock-extended";
import { type Session } from "next-auth";
import { type Model, type PrismaClient } from "database";

vi.mock("database", () => ({
  prisma: {},
}));

import { createInnerTRPCContext } from "@/server/api/trpc";
import { appRouter } from "@/server/api/root";
import { type RouterInputs } from "@/utils/api";

const makeModel = (overrides: Partial<Model> = {}): Model => ({
  id: "model1",
  name: "Untitled",
  data: "",
  published: false,
  authorId: "user1",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

describe("router", () => {
  it("unauthed user should not be able to create a model", async () => {
    const ctx = createInnerTRPCContext({ session: null });
    const caller = appRouter.createCaller(ctx);

    await expect(caller.model.create()).rejects.toThrowError();
  });

  it("authed user can create a model", async () => {
    const prisma = mockDeep<PrismaClient>();
    const session: Session = {
      expires: new Date().toISOString(),
      user: { id: "test-user-id", name: "Test User" },
    };
    const ctx = createInnerTRPCContext({ session, prisma });
    const caller = appRouter.createCaller(ctx);

    const mockModel = makeModel({
      name: "Untitled",
      authorId: "test-user-id",
    });

    prisma.model.create.mockResolvedValue(mockModel);

    const model = await caller.model.create();

    expect(prisma.model.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Untitled",
          authorId: "test-user-id",
        }),
      })
    );

    expect(model).toEqual(mockModel);
  });

  it("only owner can update a model", async () => {
    const prisma = mockDeep<PrismaClient>();
    const caller1 = appRouter.createCaller(
      createInnerTRPCContext({
        session: {
          expires: new Date().toISOString(),
          user: { id: "user1", name: "User1" },
        },
        prisma,
      })
    );
    const caller2 = appRouter.createCaller(
      createInnerTRPCContext({
        session: {
          expires: new Date().toISOString(),
          user: { id: "user2", name: "User2" },
        },
        prisma,
      })
    );

    const existing = makeModel({ authorId: "user2" });
    const updated = makeModel({
      authorId: "user2",
      name: "Renamed",
      published: true,
    });

    prisma.model.findUnique.mockResolvedValue(existing);
    prisma.model.update.mockResolvedValue(updated);

    const input: RouterInputs["model"]["update"] = {
      id: "model1",
      data: { name: "Renamed", published: true },
    };

    await expect(caller1.model.update(input)).rejects.toThrowError(
      /Only owner/
    );
    const result = await caller2.model.update(input);
    expect(result).toEqual(updated);
  });

  it("only owner can delete a model", async () => {
    const prisma = mockDeep<PrismaClient>();
    const caller1 = appRouter.createCaller(
      createInnerTRPCContext({
        session: {
          expires: new Date().toISOString(),
          user: { id: "user1", name: "User1" },
        },
        prisma,
      })
    );
    const caller2 = appRouter.createCaller(
      createInnerTRPCContext({
        session: {
          expires: new Date().toISOString(),
          user: { id: "user2", name: "User2" },
        },
        prisma,
      })
    );

    const mockModel = makeModel({ name: "", authorId: "user2" });
    prisma.model.findUnique.mockResolvedValue(mockModel);
    prisma.model.delete.mockResolvedValue(mockModel);

    const input: RouterInputs["model"]["delete"] = { id: "model1" };

    await expect(caller1.model.delete(input)).rejects.toThrowError();
    const deleted = await caller2.model.delete(input);
    expect(deleted).toEqual(mockModel);
  });

  it("allows authenticated users to fork published models and blocks private non-owner forks", async () => {
    const prisma = mockDeep<PrismaClient>();
    const caller = appRouter.createCaller(
      createInnerTRPCContext({
        session: {
          expires: new Date().toISOString(),
          user: { id: "remixer", name: "Remixer" },
        },
        prisma,
      })
    );

    const privateModel = makeModel({
      id: "priv1",
      name: "Secret",
      published: false,
      authorId: "other-user",
    });
    prisma.model.findUnique.mockResolvedValueOnce(privateModel);
    await expect(caller.model.fork({ id: "priv1" })).rejects.toThrowError(
      /Only published/
    );

    const publicModel = makeModel({
      id: "pub1",
      name: "Star Dart",
      data: "encoded-bytes",
      published: true,
      authorId: "other-user",
    });
    const remixed = makeModel({
      id: "remix1",
      name: "Star Dart (Remix)",
      data: "encoded-bytes",
      published: false,
      authorId: "remixer",
    });
    prisma.model.findUnique.mockResolvedValueOnce(publicModel);
    prisma.model.create.mockResolvedValueOnce(remixed);

    const result = await caller.model.fork({ id: "pub1" });
    expect(result).toEqual(remixed);
    expect(prisma.model.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Star Dart (Remix)",
          data: "encoded-bytes",
          authorId: "remixer",
          published: false,
        }),
      })
    );
  });
});
