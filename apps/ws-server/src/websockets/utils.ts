import type { IncomingMessage } from "http";
import type WebSocket from "ws";
import * as awarenessProtocol from "y-protocols/dist/awareness.cjs";
import * as syncProtocol from "y-protocols/dist/sync.cjs";
import { encoding, decoding, map } from "lib0";

import { persistence, type PersistenceAdapter } from "./persistence";
import WSSharedDoc from "./WSSharedDoc";

const wsReadyStateConnecting = 0;
const wsReadyStateOpen = 1;

export const docs: Map<string, WSSharedDoc> = new Map();

const messageSync = 0;
const messageAwareness = 1;

export const getYDoc = (
  docname: string,
  gc = true,
  adapter: PersistenceAdapter = persistence
): WSSharedDoc =>
  map.setIfUndefined(docs, docname, () => {
    const doc = new WSSharedDoc(docname);
    doc.gc = gc;
    doc.ready = adapter.bindState(docname, doc).catch((err) => {
      console.error(`Failed to bind state for doc "${docname}":`, err);
    });
    docs.set(docname, doc);
    return doc;
  });

const messageListener = (
  conn: WebSocket,
  doc: WSSharedDoc,
  message: Uint8Array
) => {
  try {
    const encoder = encoding.createEncoder();
    const decoder = decoding.createDecoder(message);
    const messageType = decoding.readVarUint(decoder);
    switch (messageType) {
      case messageSync:
        encoding.writeVarUint(encoder, messageSync);
        syncProtocol.readSyncMessage(decoder, encoder, doc, null);

        if (encoding.length(encoder) > 1) {
          send(doc, conn, encoding.toUint8Array(encoder));
        }
        break;
      case messageAwareness: {
        awarenessProtocol.applyAwarenessUpdate(
          doc.awareness,
          decoding.readVarUint8Array(decoder),
          conn
        );
        break;
      }
    }
  } catch (err) {
    console.error(err);
    doc.emit("error", [err]);
  }
};

const closeConn = (
  doc: WSSharedDoc,
  conn: WebSocket,
  adapter: PersistenceAdapter = persistence
) => {
  if (doc.conns.has(conn)) {
    const controlledIds = doc.conns.get(conn);
    doc.conns.delete(conn);

    if (controlledIds) {
      awarenessProtocol.removeAwarenessStates(
        doc.awareness,
        Array.from(controlledIds),
        null
      );
    }

    if (doc.conns.size === 0) {
      adapter
        .writeState(doc.name, doc)
        .catch((err) => {
          console.error(`Failed to write state for doc "${doc.name}":`, err);
        })
        .finally(() => {
          doc.destroy();
        });
      docs.delete(doc.name);
    }
  }
  conn.close();
};

export const send = (doc: WSSharedDoc, conn: WebSocket, m: Uint8Array) => {
  if (
    conn.readyState !== wsReadyStateConnecting &&
    conn.readyState !== wsReadyStateOpen
  ) {
    closeConn(doc, conn);
    return;
  }

  try {
    conn.send(m, (err) => {
      if (err != null) {
        closeConn(doc, conn);
      }
    });
  } catch {
    closeConn(doc, conn);
  }
};

const pingTimeout = 30000;

export const setupWSConnection = async (
  conn: WebSocket,
  req: IncomingMessage,
  {
    docName = (req.url ?? "/").slice(1).split("?")[0] || "default",
    gc = true,
    adapter = persistence,
  }: { docName?: string; gc?: boolean; adapter?: PersistenceAdapter } = {}
) => {
  conn.binaryType = "arraybuffer";

  const doc = getYDoc(docName, gc, adapter);
  doc.conns.set(conn, new Set());

  // Buffer incoming messages until persistence finishes hydrating the doc
  const pendingMessages: Uint8Array[] = [];
  let hydrated = false;

  conn.on("message", (message: ArrayBuffer | Buffer) => {
    const data =
      message instanceof ArrayBuffer
        ? new Uint8Array(message)
        : new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
    if (!hydrated) {
      pendingMessages.push(data);
      return;
    }
    messageListener(conn, doc, data);
  });

  // Check if connection is still alive
  let pongReceived = true;
  const pingInterval = setInterval(() => {
    if (!pongReceived) {
      if (doc.conns.has(conn)) {
        closeConn(doc, conn, adapter);
      }
      clearInterval(pingInterval);
    } else if (doc.conns.has(conn)) {
      pongReceived = false;
      try {
        conn.ping();
      } catch {
        closeConn(doc, conn, adapter);
        clearInterval(pingInterval);
      }
    }
  }, pingTimeout);

  conn.on("close", () => {
    closeConn(doc, conn, adapter);
    clearInterval(pingInterval);
  });

  conn.on("pong", () => {
    pongReceived = true;
  });

  // Wait for Postgres/Redis hydration before sending initial sync state
  await doc.ready;
  hydrated = true;

  if (!doc.conns.has(conn)) {
    return;
  }

  // Flush any messages that arrived during hydration
  for (const msg of pendingMessages) {
    messageListener(conn, doc, msg);
  }
  pendingMessages.length = 0;

  // Send sync step 1
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, messageSync);
  syncProtocol.writeSyncStep1(encoder, doc);
  send(doc, conn, encoding.toUint8Array(encoder));

  const awarenessStates = doc.awareness.getStates();
  if (awarenessStates.size > 0) {
    const awarenessEncoder = encoding.createEncoder();
    encoding.writeVarUint(awarenessEncoder, messageAwareness);
    encoding.writeVarUint8Array(
      awarenessEncoder,
      awarenessProtocol.encodeAwarenessUpdate(
        doc.awareness,
        Array.from(awarenessStates.keys())
      )
    );
    send(doc, conn, encoding.toUint8Array(awarenessEncoder));
  }
};
