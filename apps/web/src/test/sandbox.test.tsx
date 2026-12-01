import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { createEmptyEncodedDocument, decodeSceneState, encodeYDoc } from "@blocks/core";
import { afterEach, expect, it, vi } from "vitest";
import { applyUpdate, encodeStateAsUpdate } from "yjs";

import { SandboxWorkspace } from "@/components/sandbox/SandboxWorkspace";
import { createStore } from "@/stores/editor/store";

const { room, route, auth, copyLink, createModel, setModel } = vi.hoisted(() => ({
  room: { id: "test-sandbox", data: "" },
  route: {
    isReady: true,
    query: { room: "test-sandbox" },
    replace: vi.fn().mockResolvedValue(true),
  },
  auth: { status: "unauthenticated", data: null as { user: { id: string } } | null },
  copyLink: vi.fn().mockResolvedValue(undefined),
  createModel: vi.fn(),
  setModel: vi.fn(),
}));

vi.mock("next/router", () => ({
  useRouter: () => route,
}));
vi.mock("next-auth/react", () => ({
  useSession: () => auth,
}));
vi.mock("@/utils/api", () => ({
  api: {
    model: {
      get: { useQuery: ({ id }: { id: string }) => ({ data: id === room.id ? room : undefined }) },
      create: { useMutation: () => ({ mutateAsync: createModel }) },
    },
    useContext: () => ({ model: { get: { setData: setModel } } }),
  },
}));
vi.mock("@/components/editor/Scene", () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  route.query.room = room.id;
  auth.data = null;
  auth.status = "unauthenticated";
});

it("syncs sandbox edits, spawns, and physics controls across room documents", () => {
  const model = {
    id: "test-sandbox",
    data: createEmptyEncodedDocument(),
    authorId: "host",
    name: "Live Sandbox",
    published: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const host = createStore(model, { sandbox: true });
  const guest = createStore(model, { sandbox: true });

  try {
    expect(guest.localState.executionMode).toBe("live");
    host.actions.setPartKind("bumper");
    host.actions.addCubes([[1, 0, 1]]);
    host.actions.setPartKind("cube");
    const firstCube = host.actions.addCubes([[0, 3, 0]]);
    host.actions.addCubes([[0, 3, 0]]);
    host.actions.removeCubes(firstCube.createdPartIds);
    host.actions.setPartKind("sphere");
    host.actions.addCubes([[0, 0, 0]]);
    host.actions.addCubes([[0, 0, 0]]);
    host.actions.triggerLiveDrop("sphere");
    host.actions.dispatch({
      type: "fill_box",
      bounds: { min: [2, 3, 0], max: [4, 4, 1] },
      color: "#ff0000",
      layer: host.localState.activeLayer,
      kind: "cube",
    });
    const requests = host.drainLoosePartRequests();
    expect(requests.map(({ part }) => part?.position)).toEqual([
      [0, 3, 0], [0, 3, 0], undefined, [0, 0, 0], [0, 0, 0], [0, 7.5, 0],
      [2.5, 3.5, 0.5], [3.5, 3.5, 0.5],
    ]);
    expect(requests[0]?.id).toBe(requests[2]?.id);
    expect(requests[0]?.id).not.toBe(requests[1]?.id);
    host.actions.setExecutionMode("edit");
    host.actions.setPartKind("cube");
    host.actions.addCubes([[4, 0, 0]]);
    host.actions.resetPhysics();
    applyUpdate(guest.ydoc, encodeStateAsUpdate(host.ydoc));

    expect(Object.values(guest.sharedState.parts)).toEqual([
      expect.objectContaining({ kind: "bumper" }),
      expect.objectContaining({ kind: "cube" }),
    ]);
    expect(guest.localState.executionMode).toBe("edit");
    expect(guest.localState.physicsResetSeq).toBe(1);

    const lateGuest = createStore(
      { ...model, data: encodeYDoc(host.ydoc) },
      { sandbox: true }
    );
    try {
      expect(lateGuest.localState.executionMode).toBe("edit");
    } finally {
      lateGuest.destroy();
    }

    guest.actions.setExecutionMode("live");
    applyUpdate(host.ydoc, encodeStateAsUpdate(guest.ydoc));
    expect(host.localState.executionMode).toBe("live");
  } finally {
    guest.destroy();
    host.destroy();
  }
});

it("lets an agent copy the shared sandbox link by name", async () => {
  room.data = createEmptyEncodedDocument();
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: copyLink },
  });
  try {
    const agent = createAgent();
    render(<SandboxWorkspace />);
    await screen.findByRole("button", { name: "Copy room link" });
    await act(async () => {
      const result = await agent.act({
        steps: [{ ref: "Copy room link", action: "press" }],
      });
      expect(result.ok, result.error?.message).toBe(true);
    });
    await waitFor(() => expect(copyLink).toHaveBeenCalledWith(window.location.href));
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
  } finally {
    if (originalClipboard) {
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  }
});

it("saves the current sandbox and opens its shareable room", async () => {
  route.query.room = "";
  auth.status = "authenticated";
  auth.data = { user: { id: "host" } };
  createModel.mockImplementation(async ({ data }) => ({ ...room, data }));

  const agent = createAgent();
  render(<SandboxWorkspace />);
  await screen.findByRole("button", { name: "Start shared room" });
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Start shared room", action: "press" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });

  expect(route.replace).toHaveBeenCalledWith("/sandbox?room=test-sandbox");
  const [{ name, data }] = createModel.mock.calls[0]!;
  expect(name).toBe("Live Sandbox");
  expect(decodeSceneState(data).parts.ramp_slope?.kind).toBe("wedge");
});
