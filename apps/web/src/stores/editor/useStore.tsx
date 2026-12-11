import React, {
  useEffect,
  useState,
  createContext,
  useContext,
  useMemo,
} from "react";
import { type Model } from "database";
import { useSnapshot } from "valtio";
import * as yPresence from "y-presence";
import { uniq } from "lodash";

import { createStore, type AwarenessProps } from "./store";

type StoreProps = ReturnType<typeof createStore>;

export const StoreContext = createContext<StoreProps>({} as never);

export const StoreProvider = ({
  model,
  children,
  sandbox,
  offline,
}: {
  model: Model;
  sandbox?: boolean;
  offline?: boolean;
  children: React.ReactNode;
}) => {
  const [store, setStore] = useState<ReturnType<typeof createStore>>();

  useEffect(
    () => {
      const _store = createStore(model, { sandbox, offline });
      setStore(_store);

      return () => {
        _store.destroy();
        setStore(undefined);
      };
    },
    // don't rebuild document for existing model
    [model.id, sandbox, offline] // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (store === undefined) return null;

  return (
    <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
  );
};

export const useStore = () => useContext(StoreContext);

/**
 * Selectors
 */
export const useUsers = () => {
  const { provider } = useStore();
  return yPresence.useUsers(provider.awareness) as Map<number, AwarenessProps>;
};

export const useSelf = () => {
  const { provider } = useStore();
  return yPresence.useSelf(provider.awareness);
};

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export const useConnectionStatus = (): ConnectionStatus => {
  const { provider } = useStore();
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    provider.wsconnected ? "connected" : "connecting"
  );

  useEffect(() => {
    if (typeof provider.on !== "function") return;
    const handleStatus = (event: { status: ConnectionStatus }) => {
      setStatus(event.status);
    };
    const handleClose = (event: CloseEvent | null) => {
      if (event && event.code !== 1000) {
        console.warn(
          `[blocks] WebSocket closed (code=${event.code}, reason=${
            event.reason || "none"
          })`
        );
      }
    };
    const handleError = (event: Event) => {
      console.warn("[blocks] WebSocket connection error:", event);
    };
    provider.on("status", handleStatus);
    provider.on("connection-close", handleClose);
    provider.on("connection-error", handleError);
    return () => {
      if (typeof provider.off === "function") {
        provider.off("status", handleStatus);
        provider.off("connection-close", handleClose);
        provider.off("connection-error", handleError);
      }
    };
  }, [provider]);

  return status;
};

export const useActions = () => {
  const { actions } = useStore();
  return actions;
};

export const useUndoStack = (): {
  undoStack: unknown[];
  redoStack: unknown[];
} => {
  const { undoManager } = useStore();
  const [stacks, setStacks] = useState<{
    undoStack: typeof undoManager.undoStack;
    redoStack: typeof undoManager.redoStack;
  }>(() => ({
    undoStack: [...undoManager.undoStack],
    redoStack: [...undoManager.redoStack],
  }));

  useEffect(() => {
    const syncStacks = () => {
      setStacks({
        undoStack: [...undoManager.undoStack],
        redoStack: [...undoManager.redoStack],
      });
    };

    syncStacks();
    undoManager.on("stack-item-added", syncStacks);
    undoManager.on("stack-item-popped", syncStacks);

    return () => {
      undoManager.off("stack-item-added", syncStacks);
      undoManager.off("stack-item-popped", syncStacks);
    };
  }, [undoManager]);

  return stacks;
};

export const useLocalState = () => {
  const { localState } = useStore();
  return useSnapshot(localState);
};

export const useSharedState = () => {
  const { sharedState } = useStore();
  return useSnapshot(sharedState);
};

export const useVisibleParts = () => {
  const { parts, layers } = useSharedState();
  return useMemo(() => {
    return Object.keys(parts)
      .filter((id) => {
        const part = parts[id];
        return Boolean(part && layers[part.layer]?.visible);
      })
      .map((id) => ({ id, ...parts[id]! }));
  }, [parts, layers]);
};

export const useVisibleCubes = useVisibleParts;

export const useAssemblies = () => {
  const { assemblies } = useSharedState();
  return useMemo(() => Object.values(assemblies), [assemblies]);
};

export const useSelectedAssembly = () => {
  const { assemblies } = useSharedState();
  const { selectedAssemblyId } = useLocalState();
  return useMemo(
    () => (selectedAssemblyId ? assemblies[selectedAssemblyId] ?? null : null),
    [assemblies, selectedAssemblyId]
  );
};

export const useSelectedCubes = () => {
  const { parts } = useSharedState();
  const { selected } = useLocalState();
  return useMemo(
    () =>
      selected
        .filter((id) => Boolean(parts[id]))
        .map((id) => ({ id, ...parts[id]! })),
    [parts, selected]
  );
};

export const useUsedColors = () => {
  const { parts } = useSharedState();
  return useMemo(
    () => uniq(Object.values(parts).map((d) => d.color)),
    [parts]
  );
};

export const useLayers = () => {
  const { layers, layerOrder } = useSharedState();
  return useMemo(
    () =>
      layerOrder
        .filter((id) => Boolean(layers[id]))
        .map((id) => ({ id, ...layers[id]! })),
    [layers, layerOrder]
  );
};
