import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { type Model } from "database";
import { decodeYDoc, YJS_ROOT_MAP } from "@blocks/core";
import { env } from "@/env.mjs";

export const LOCAL_ORIGIN = "local";

const wsServerUrl = env.NEXT_PUBLIC_WS_SERVER || "ws://localhost:4444";

const getHttpServerUrl = (rawWsUrl: string): string | null => {
  try {
    const parsed = new URL(rawWsUrl);
    const protocol = parsed.protocol === "wss:" ? "https:" : "http:";
    return `${protocol}//${parsed.host}`;
  } catch {
    return null;
  }
};

const httpServerUrl = getHttpServerUrl(wsServerUrl);

export const getBaseDocument = (docStr: string) => decodeYDoc(docStr);

export interface RoomSync {
  ydoc: Y.Doc;
  ymap: Y.Map<unknown>;
  provider: WebsocketProvider;
  undoManager: Y.UndoManager;
  clientId: number;
  capture: () => void;
  flush: () => Promise<void>;
  destroy: () => void;
}

/**
 * Encapsulates the Y.Doc, Cloudflare Durable Object WebSocket provider,
 * local-only UndoManager, and best-effort snapshot flush lifecycle.
 */
export const createRoomSync = (
  model: Model,
  onSyncFromYDoc: (
    events?: ReadonlyArray<Y.YEvent<Y.AbstractType<unknown>>>
  ) => void,
  connect = true
): RoomSync => {
  const ydoc = getBaseDocument(model.data);
  let hasLocalMutation = false;
  const handleYDocUpdate = (_update: Uint8Array, origin: unknown) => {
    if (origin === LOCAL_ORIGIN) {
      hasLocalMutation = true;
    }
  };
  ydoc.on("update", handleYDocUpdate);

  // Disable BroadcastChannel so every tab syncs exclusively through the authoritative
  // Cloudflare Durable Object room (prevents stale tabs from cross-talking locally).
  const provider = new WebsocketProvider(wsServerUrl, model.id, ydoc, {
    disableBc: true,
    connect,
  });

  const ymap = ydoc.getMap(YJS_ROOT_MAP);

  const undoManager = new Y.UndoManager(ymap, {
    captureTimeout: Infinity,
    trackedOrigins: new Set([LOCAL_ORIGIN]),
  });
  const capture = () => undoManager.stopCapturing();

  const handleDeepObserve = (
    events: Y.YEvent<Y.AbstractType<unknown>>[]
  ) => {
    onSyncFromYDoc(events);
  };
  ymap.observeDeep(handleDeepObserve);

  const handleProviderSync = (isSynced: boolean) => {
    if (isSynced) {
      onSyncFromYDoc();
    }
  };
  if (typeof provider.on === "function") {
    provider.on("sync", handleProviderSync);
  }

  const flush = async () => {
    // Never wake the Durable Object with a flush HTTP call if this tab made no edits
    if (!connect || !hasLocalMutation) return;
    if (!httpServerUrl || typeof fetch !== "function") return;
    hasLocalMutation = false;
    try {
      await fetch(`${httpServerUrl}/${encodeURIComponent(model.id)}/flush`, {
        method: "POST",
        keepalive: true,
        signal: AbortSignal.timeout(2000),
      });
    } catch {
      // Best-effort flush; the Durable Object alarm will also persist to Postgres
      hasLocalMutation = true;
    }
  };

  const handlePageHide = () => {
    void flush();
  };
  const handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      void flush();
    } else if (
      document.visibilityState === "visible" &&
      !provider.wsconnected &&
      typeof provider.connect === "function"
    ) {
      provider.connect();
    }
  };
  const handleOnline = () => {
    if (!provider.wsconnected && typeof provider.connect === "function") {
      provider.connect();
    }
  };

  if (connect && typeof window !== "undefined") {
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  return {
    ydoc,
    ymap,
    provider,
    undoManager,
    clientId: provider.awareness.clientID,
    capture,
    flush,
    destroy: () => {
      if (connect && typeof window !== "undefined") {
        window.removeEventListener("pagehide", handlePageHide);
        window.removeEventListener("online", handleOnline);
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      if (typeof provider.off === "function") {
        provider.off("sync", handleProviderSync);
      }
      ymap.unobserveDeep(handleDeepObserve);
      ydoc.off("update", handleYDocUpdate);
      provider.destroy();
      undoManager.destroy();
      ydoc.destroy();
      void flush();
    },
  };
};
