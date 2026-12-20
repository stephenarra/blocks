import { createEmptyEncodedDocument, encodeYDoc } from "@blocks/core";
import { expect, it } from "vitest";
import { applyUpdate, encodeStateAsUpdate } from "yjs";

import { createStore } from "@/stores/editor/store";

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

