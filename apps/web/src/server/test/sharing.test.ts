import { describe, expect, it, vi } from "vitest";
import { mockDeep } from "vitest-mock-extended";
import type { PrismaClient } from "database";
import {
  applyCommand,
  createDefaultSceneState,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  type SceneState,
} from "@blocks/core";

vi.mock("database", () => ({
  prisma: {},
}));

import { createInnerTRPCContext } from "@/server/api/trpc";
import { appRouter } from "@/server/api/root";

const makeModel = (overrides: Record<string, unknown> = {}) => ({
  id: "model1",
  name: "Lab Invention",
  data: "",
  published: false,
  authorId: "author-1",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

const makeSession = (id: string) => ({
  expires: new Date(Date.now() + 60_000).toISOString(),
  user: { id, name: id },
});

const makeLabData = (): string => {
  const state = createDefaultSceneState(undefined, "lab");
  const a = applyCommand(state, {
    type: "add_parts",
    positions: [[0, 0, 0]],
    color: "#06B6D4",
    layer: DEFAULT_LAYER_ID,
    kind: "switch",
    label: "START",
  });
  const b = applyCommand(state, {
    type: "add_parts",
    positions: [[1, 0, 0]],
    color: "#FACC15",
    layer: DEFAULT_LAYER_ID,
    kind: "lamp",
    label: "DONE",
  });
  applyCommand(state, {
    type: "add_wire",
    fromPartId: a.createdPartIds[0]!,
    toPartId: b.createdPartIds[0]!,
    fromPort: "out",
    toPort: "in",
    kind: "power",
    label: "SIGNAL",
  });
  return encodeSceneState(state);
};

describe("model sharing permissions", () => {
  it("hides private saves from visitors while keeping them visible to their owner", async () => {
    const prisma = mockDeep<PrismaClient>();
    const privateModel = makeModel({ published: false, authorId: "owner" });
    prisma.model.findUnique.mockResolvedValue(privateModel as never);

    const anonymous = appRouter.createCaller(
      createInnerTRPCContext({ session: null, prisma })
    );
    await expect(anonymous.model.get({ id: "model1" })).resolves.toBeNull();

    const other = appRouter.createCaller(
      createInnerTRPCContext({ session: makeSession("other"), prisma })
    );
    await expect(other.model.get({ id: "model1" })).resolves.toBeNull();

    const owner = appRouter.createCaller(
      createInnerTRPCContext({ session: makeSession("owner"), prisma })
    );
    await expect(owner.model.get({ id: "model1" })).resolves.toBe(
      privateModel
    );
  });

  it("serves published public models without a session", async () => {
    const prisma = mockDeep<PrismaClient>();
    const publicModel = makeModel({ published: true, authorId: "owner" });
    prisma.model.findUnique.mockResolvedValue(publicModel as never);
    const anonymous = appRouter.createCaller(
      createInnerTRPCContext({ session: null, prisma })
    );
    await expect(anonymous.model.get({ id: "model1" })).resolves.toBe(
      publicModel
    );
  });

  it("forks a public Lab invention without dropping functional wires", async () => {
    const prisma = mockDeep<PrismaClient>();
    const data = makeLabData();
    const source = makeModel({
      id: "lab-public",
      name: "Marble Sorter",
      data,
      published: true,
      authorId: "inventor",
    });
    const forked = makeModel({
      id: "lab-remix",
      name: "Marble Sorter (Remix)",
      data,
      published: false,
      authorId: "remixer",
    });
    prisma.model.findUnique.mockResolvedValueOnce(source as never);
    prisma.model.create.mockResolvedValueOnce(forked as never);

    const caller = appRouter.createCaller(
      createInnerTRPCContext({ session: makeSession("remixer"), prisma })
    );
    const result = await caller.model.fork({ id: "lab-public" });
    expect(result).toEqual(forked);
    expect(prisma.model.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          data,
          published: false,
          authorId: "remixer",
          name: "Marble Sorter (Remix)",
        }),
      })
    );

    const decoded: SceneState = decodeSceneState(result.data);
    expect(decoded.workspaceMode).toBe("lab");
    expect(Object.values(decoded.wires ?? {})).toHaveLength(1);
    expect(Object.values(decoded.parts).map((part) => part.label)).toEqual([
      "START",
      "DONE",
    ]);
  });
});
