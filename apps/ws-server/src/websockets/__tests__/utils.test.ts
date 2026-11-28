import { EventEmitter } from "events";
import type { IncomingMessage } from "http";
import type WebSocket from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { createEmptyYDoc, YJS_ROOT_MAP } from "@blocks/core";

vi.mock("../persistence", () => ({
  persistence: {
    bindState: vi.fn().mockResolvedValue(undefined),
    writeState: vi.fn().mockResolvedValue(undefined),
  },
}));

import { docs, setupWSConnection } from "../utils";
import type { PersistenceAdapter } from "../persistence";

class FakeWebSocket extends EventEmitter {
  readyState = 1;
  binaryType = "arraybuffer";
  sent: Uint8Array[] = [];

  send(data: Uint8Array, cb?: (err?: Error) => void) {
    this.sent.push(data);
    cb?.();
  }

  ping() {}
  close() {
    this.readyState = 3;
  }
}

describe("ws-server setupWSConnection", () => {
  afterEach(() => {
    for (const doc of docs.values()) {
      doc.destroy();
    }
    docs.clear();
  });

  it("waits for async persistence hydration before sending sync step 1", async () => {
    let resolveBind!: () => void;
    const bindPromise = new Promise<void>((resolve) => {
      resolveBind = resolve;
    });

    const adapter: PersistenceAdapter = {
      bindState: async (_docName, ydoc) => {
        await bindPromise;
        const hydrated = createEmptyYDoc();
        Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(hydrated));
        hydrated.destroy();
      },
      writeState: vi.fn().mockResolvedValue(undefined),
    };

    const conn = new FakeWebSocket();
    const req = { url: "/model-123" } as IncomingMessage;

    const setupPromise = setupWSConnection(
      conn as unknown as WebSocket,
      req,
      { adapter }
    );

    // Not hydrated yet: nothing sent
    expect(conn.sent).toHaveLength(0);

    resolveBind();
    await setupPromise;

    // Now hydrated and sync step 1 sent
    expect(conn.sent.length).toBeGreaterThan(0);
    const doc = docs.get("model-123");
    expect(doc?.getMap(YJS_ROOT_MAP).get("layerOrder")).toBeDefined();

    // Closing last connection triggers writeState and cleans up doc
    conn.emit("close");
    expect(adapter.writeState).toHaveBeenCalledWith("model-123", doc);
    expect(docs.has("model-123")).toBe(false);
  });
});
