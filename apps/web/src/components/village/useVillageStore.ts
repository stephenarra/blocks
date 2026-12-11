import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import {
  advanceDeckState,
  applyVillageCommand,
  applyVillageCommandToYDoc,
  buildCommandsForCardPlacement,
  claimNextDeckCursorInYDoc,
  consumeCardCharge,
  createInitialDeckState,
  createStarterVillage,
  createVillageSimState,
  cycleCardInHand,
  deriveVillageFeatures,
  drawNextVillageCard,
  getValidCellsForCard,
  inspectVillageDiagnostics,
  isValidCardPlacement,
  readVillageGameStateFromYDoc,
  readVillageWorldFromYDoc,
  stepVillageSim,
  tileKey,
  updateVillageGameStateInYDoc,
  VILLAGE_GRID_SIZE,
  VILLAGE_HAND_SIZE,
  writeVillageWorldToYDoc,
  YJS_VILLAGE_ROOT,
  type DerivedVillageFeatures,
  type GridCoord,
  type VillageBuildingKind,
  type VillageCard,
  type VillageColorId,
  type VillageCommand,
  type VillageDeckState,
  type VillageDiagnostics,
  type VillageRoomGameState,
  type VillageSimState,
  type VillageWorld,
} from "@blocks/core";

export type VillageTool = "path" | "build" | "wall" | "terra" | "erase";
export type VillageTerraBrush = "meadow" | "hill" | "water" | "trees" | "flowers";
export type VillageSimSpeed = 0 | 1 | 2;
export type VillageConnectionStatus = "local" | "connecting" | "local-tabs" | "connected";

export interface VillagePeerCursor {
  clientId: number;
  name: string;
  color: string;
  gx: number;
  gz: number;
}

export interface VillageStoreState {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  simState: VillageSimState;
  /** Latest sim, updated every animation frame. VillageLife can read this from `useFrame` without re-rendering React. */
  simStateRef: MutableRefObject<VillageSimState>;
  diagnostics: VillageDiagnostics;
  tool: VillageTool;
  setTool: (tool: VillageTool) => void;
  buildKind: VillageBuildingKind;
  setBuildKind: (kind: VillageBuildingKind) => void;
  buildColor: VillageColorId;
  setBuildColor: (color: VillageColorId) => void;
  terraBrush: VillageTerraBrush;
  setTerraBrush: (brush: VillageTerraBrush) => void;
  speed: VillageSimSpeed;
  setSpeed: (speed: VillageSimSpeed) => void;
  hoveredCell: GridCoord | null;
  setHoveredCell: (cell: GridCoord | null) => void;
  broadcastCursor: (cell: GridCoord | null) => void;
  peerCursors: VillagePeerCursor[];
  peerCount: number;
  connectionStatus: VillageConnectionStatus;
  canUndo: boolean;
  canRedo: boolean;
  dispatch: (command: VillageCommand) => void;
  dispatchBatch: (commands: VillageCommand[]) => void;
  undo: () => void;
  redo: () => void;
  /** Advance the sim by `dt` seconds. The hook already calls this while `speed` is above 0. */
  stepSim: (dt: number) => void;
  deckState: VillageDeckState;
  selectedCardId: string | null;
  selectCard: (cardId: string | null) => void;
  selectedCard: VillageCard | null;
  /** `tileKey(gx, gz)` cells where the selected Flow card may be placed. */
  validCardCells: Set<string>;
  playCardAt: (cell: GridCoord) => boolean;
  cycleCard: (cardId: string) => void;
}

const HISTORY_LIMIT = 40;
const LOCAL_ORIGIN = "village-local";
const GAME_ORIGIN = "village-game";
const SIM_PUBLISH_MS = 50;
const DIAGNOSTIC_PUBLISH_MS = 250;
const CURSOR_BROADCAST_MS = 80;
const CONNECT_FALLBACK_MS = 1200;
const DUSK_SYNC_SEC = 0.5;

const createFlowStarter = (): VillageWorld => ({
  ...createStarterVillage("meadow_island"),
  mode: "flow",
});

const deckPublishKey = (deck: VillageDeckState): string => {
  const hand = deck.hand.map((card) => `${card.id}:${card.charges}`).join(",");
  return [
    deck.seed,
    hand,
    deck.cardsPlayed,
    deck.cycleCount,
    Math.round(deck.drawProgress * 20),
    Math.ceil(deck.duskRemaining),
  ].join("|");
};

const nextDeckSeed = (current: number): number => {
  const mixed = (Math.floor(performance.now() * 1000) ^ ((current + 1) >>> 0) ^ 0x9e3779b9) >>> 0;
  return mixed === current ? (current + 1) >>> 0 : mixed;
};

const PEER_NAMES = ["Pip", "Moss", "Bram", "Lark", "Nell", "Wren", "Otto", "Ivy"] as const;
const PEER_COLORS = [
  "#e07a5f",
  "#7d9a78",
  "#e0a14a",
  "#4f7f9a",
  "#c46b4a",
  "#8b6b9a",
  "#d36b5f",
  "#3f8f78",
] as const;

interface VillageAwareness {
  clientID: number;
  setLocalState: (state: Record<string, unknown> | null) => void;
  setLocalStateField: (field: string, value: unknown) => void;
  getStates: () => Map<number, Record<string, unknown>>;
  on: (name: string, fn: () => void) => void;
  off: (name: string, fn: () => void) => void;
}

interface HistorySession {
  before: VillageWorld | null;
  commands: VillageCommand[];
  via: "local" | "ydoc";
}

const cloneVillage = (world: VillageWorld): VillageWorld => structuredClone(world);

const sameVillage = (a: VillageWorld, b: VillageWorld): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

const readWsUrl = (): string | null => {
  const value = process.env.NEXT_PUBLIC_WS_SERVER;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const identityFor = (clientId: number): { name: string; color: string } => {
  const index = Math.abs(clientId) % PEER_NAMES.length;
  return {
    name: PEER_NAMES[index] ?? "Pip",
    color: PEER_COLORS[index] ?? "#e07a5f",
  };
};

const readCursor = (
  state: Record<string, unknown>
): { gx: number; gz: number; name?: string; color?: string } | null => {
  const cursor = state.villageCursor;
  if (!cursor || typeof cursor !== "object") return null;
  const record = cursor as Record<string, unknown>;
  const { gx, gz } = record;
  if (typeof gx !== "number" || typeof gz !== "number") return null;
  if (!Number.isInteger(gx) || !Number.isInteger(gz)) return null;
  if (gx < 0 || gz < 0 || gx >= VILLAGE_GRID_SIZE || gz >= VILLAGE_GRID_SIZE) return null;
  const name = typeof record.name === "string" ? record.name : undefined;
  const color = typeof record.color === "string" ? record.color : undefined;
  return { gx, gz, name, color };
};

const samePeers = (a: VillagePeerCursor[], b: VillagePeerCursor[]): boolean => {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (!left || !right) return false;
    if (
      left.clientId !== right.clientId ||
      left.gx !== right.gx ||
      left.gz !== right.gz ||
      left.name !== right.name ||
      left.color !== right.color
    ) {
      return false;
    }
  }
  return true;
};

const trimSnapshots = (stack: VillageWorld[]) => {
  if (stack.length > HISTORY_LIMIT) {
    stack.splice(0, stack.length - HISTORY_LIMIT);
  }
};

const trimGroups = (stack: VillageCommand[][]) => {
  if (stack.length > HISTORY_LIMIT) {
    stack.splice(0, stack.length - HISTORY_LIMIT);
  }
};

const trimUndoManager = (undoManager: Y.UndoManager) => {
  if (undoManager.undoStack.length > HISTORY_LIMIT) {
    undoManager.undoStack.splice(0, undoManager.undoStack.length - HISTORY_LIMIT);
  }
  if (undoManager.redoStack.length > HISTORY_LIMIT) {
    undoManager.redoStack.splice(0, undoManager.redoStack.length - HISTORY_LIMIT);
  }
};

/**
 * Solo villages keep a snapshot history. A room id attaches the same commands
 * to a Y.Doc and, when `NEXT_PUBLIC_WS_SERVER` is set, to the websocket room.
 * The sim advances on its own rAF and publishes React state at ~20Hz.
 */
export const useVillageStore = (roomId?: string | null): VillageStoreState => {
  const [world, setWorld] = useState<VillageWorld>(() => createFlowStarter());
  const [simState, setSimState] = useState<VillageSimState>(() => createVillageSimState());
  const [diagnostics, setDiagnostics] = useState<VillageDiagnostics>(() =>
    inspectVillageDiagnostics(createFlowStarter(), createVillageSimState())
  );
  const [deckState, setDeckState] = useState<VillageDeckState>(() => createInitialDeckState());
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [tool, setToolState] = useState<VillageTool>("path");
  const [buildKind, setBuildKindState] = useState<VillageBuildingKind>("cottage");
  const [buildColor, setBuildColorState] = useState<VillageColorId>("terracotta");
  const [terraBrush, setTerraBrushState] = useState<VillageTerraBrush>("meadow");
  const [speed, setSpeedState] = useState<VillageSimSpeed>(1);
  const [hoveredCell, setHoveredCellState] = useState<GridCoord | null>(null);
  const [peerCursors, setPeerCursors] = useState<VillagePeerCursor[]>([]);
  const [peerCount, setPeerCount] = useState(1);
  const [connectionStatus, setConnectionStatus] = useState<VillageConnectionStatus>("local");
  const [undoDepth, setUndoDepth] = useState(0);
  const [redoDepth, setRedoDepth] = useState(0);

  const worldRef = useRef(world);
  worldRef.current = world;
  const simRef = useRef(simState);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const modeRef = useRef<"solo" | "live">(roomId ? "live" : "solo");
  modeRef.current = roomId ? "live" : "solo";
  const syncedRef = useRef(false);
  const seenRoomRef = useRef(roomId);
  if (seenRoomRef.current !== roomId) {
    seenRoomRef.current = roomId;
    syncedRef.current = false;
  }
  const ydocRef = useRef<Y.Doc | null>(null);
  const undoManagerRef = useRef<Y.UndoManager | null>(null);
  const awarenessRef = useRef<VillageAwareness | null>(null);
  const identityRef = useRef(identityFor(1));
  const undoStackRef = useRef<VillageWorld[]>([]);
  const redoStackRef = useRef<VillageWorld[]>([]);
  const pendingGroupsRef = useRef<VillageCommand[][]>([]);
  const redoGroupsRef = useRef<VillageCommand[][]>([]);
  const sessionRef = useRef<HistorySession | null>(null);
  const sessionGenRef = useRef(0);
  const mountedRef = useRef(true);
  const lastSimPublishRef = useRef(0);
  const lastDiagPublishRef = useRef(0);
  const cursorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cursorPendingRef = useRef<GridCoord | null | undefined>(undefined);
  const cursorSentAtRef = useRef(0);
  const deckRef = useRef(deckState);
  const selectedCardIdRef = useRef<string | null>(null);
  const lastDeckKeyRef = useRef(deckPublishKey(deckState));
  const sharedDuskRef = useRef(0);
  const duskTickRef = useRef(0);
  const dispatchRef = useRef<(command: VillageCommand) => void>(() => {});
  const dispatchBatchRef = useRef<(commands: VillageCommand[]) => void>(() => {});
  const mirrorGameRef = useRef<(game: VillageRoomGameState) => void>(() => {});
  const resetDeckRef = useRef<() => void>(() => {});
  const advanceDeckRef = useRef<(simDt: number) => void>(() => {});

  const commitWorld = useCallback((next: VillageWorld) => {
    worldRef.current = next;
    setWorld(next);
  }, []);

  const publishHistory = useCallback(() => {
    const manager = undoManagerRef.current;
    if (modeRef.current === "live" && syncedRef.current && manager) {
      setUndoDepth(manager.undoStack.length);
      setRedoDepth(manager.redoStack.length);
      return;
    }
    setUndoDepth(undoStackRef.current.length);
    setRedoDepth(redoStackRef.current.length);
  }, []);

  const resetSim = useCallback(() => {
    const fresh = createVillageSimState();
    simRef.current = fresh;
    setSimState(fresh);
    setDiagnostics(inspectVillageDiagnostics(worldRef.current, fresh));
  }, []);

  const publishSim = useCallback((forceDiagnostics: boolean) => {
    const now = performance.now();
    if (now - lastSimPublishRef.current >= SIM_PUBLISH_MS) {
      lastSimPublishRef.current = now;
      setSimState(simRef.current);
    }
    if (forceDiagnostics || now - lastDiagPublishRef.current >= DIAGNOSTIC_PUBLISH_MS) {
      lastDiagPublishRef.current = now;
      setDiagnostics(inspectVillageDiagnostics(worldRef.current, simRef.current));
    }
  }, []);

  const stepSim = useCallback(
    (dt: number) => {
      const beforeServed = simRef.current.servedCount;
      simRef.current = stepVillageSim(simRef.current, worldRef.current, dt);
      const afterServed = simRef.current.servedCount;
      const ydoc = ydocRef.current;
      if (
        afterServed > beforeServed &&
        modeRef.current === "live" &&
        syncedRef.current &&
        ydoc
      ) {
        updateVillageGameStateInYDoc(ydoc, { servedCount: afterServed }, GAME_ORIGIN);
      }
      publishSim(false);
    },
    [publishSim]
  );

  const finishSession = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (!session || !mountedRef.current) return;
    const applied = session.commands.slice();
    if (session.via === "ydoc") {
      const manager = undoManagerRef.current;
      if (manager) {
        manager.stopCapturing();
        trimUndoManager(manager);
      }
      publishHistory();
      return;
    }
    const snapshot = session.before;
    if (!snapshot || sameVillage(snapshot, worldRef.current)) return;
    undoStackRef.current.push(snapshot);
    trimSnapshots(undoStackRef.current);
    redoStackRef.current = [];
    if (modeRef.current === "live") {
      pendingGroupsRef.current.push(applied);
      trimGroups(pendingGroupsRef.current);
      redoGroupsRef.current = [];
    }
    publishHistory();
  }, [publishHistory]);

  const enqueue = useCallback(
    (commands: VillageCommand[]) => {
      if (commands.length === 0 || !mountedRef.current) return;
      const live = modeRef.current === "live";
      const manager = undoManagerRef.current;
      const ydoc = ydocRef.current;
      const via: HistorySession["via"] =
        live && syncedRef.current && ydoc && manager ? "ydoc" : "local";

      if (!sessionRef.current) {
        sessionGenRef.current += 1;
        const generation = sessionGenRef.current;
        sessionRef.current = {
          before: via === "local" ? cloneVillage(worldRef.current) : null,
          commands: [],
          via,
        };
        queueMicrotask(() => {
          if (sessionGenRef.current !== generation) return;
          finishSession();
        });
      }

      const session = sessionRef.current;
      if (!session) return;
      session.commands.push(...commands);

      if (session.via === "ydoc" && ydoc) {
        for (const command of commands) {
          applyVillageCommandToYDoc(ydoc, command, LOCAL_ORIGIN);
        }
        if (commands.some((command) => command.type === "load_preset")) {
          resetDeckRef.current();
        }
        return;
      }

      let next = worldRef.current;
      for (const command of commands) {
        next = applyVillageCommand(next, command);
      }
      commitWorld(next);
      if (commands.some((command) => command.type === "load_preset")) {
        resetDeckRef.current();
      }
    },
    [commitWorld, finishSession]
  );

  const dispatch = useCallback((command: VillageCommand) => enqueue([command]), [enqueue]);

  const dispatchBatch = useCallback(
    (commands: VillageCommand[]) => enqueue(commands),
    [enqueue]
  );

  const undo = useCallback(() => {
    if (!mountedRef.current) return;
    const manager = undoManagerRef.current;
    if (modeRef.current === "live" && syncedRef.current && manager) {
      manager.undo();
      trimUndoManager(manager);
      publishHistory();
      return;
    }
    const snapshot = undoStackRef.current.pop();
    if (!snapshot) return;
    redoStackRef.current.push(cloneVillage(worldRef.current));
    if (modeRef.current === "live") {
      const group = pendingGroupsRef.current.pop();
      if (group) redoGroupsRef.current.push(group);
    }
    commitWorld(snapshot);
    publishHistory();
  }, [commitWorld, publishHistory]);

  const redo = useCallback(() => {
    if (!mountedRef.current) return;
    const manager = undoManagerRef.current;
    if (modeRef.current === "live" && syncedRef.current && manager) {
      manager.redo();
      trimUndoManager(manager);
      publishHistory();
      return;
    }
    const snapshot = redoStackRef.current.pop();
    if (!snapshot) return;
    undoStackRef.current.push(cloneVillage(worldRef.current));
    if (modeRef.current === "live") {
      const group = redoGroupsRef.current.pop();
      if (group) pendingGroupsRef.current.push(group);
    }
    commitWorld(snapshot);
    publishHistory();
  }, [commitWorld, publishHistory]);

  const flushCursor = useCallback(() => {
    cursorTimerRef.current = null;
    const pending = cursorPendingRef.current;
    cursorPendingRef.current = undefined;
    const awareness = awarenessRef.current;
    if (!awareness || pending === undefined) return;
    cursorSentAtRef.current = performance.now();
    if (!pending) {
      awareness.setLocalStateField("villageCursor", null);
      return;
    }
    const { name, color } = identityRef.current;
    awareness.setLocalStateField("villageCursor", {
      gx: pending.gx,
      gz: pending.gz,
      name,
      color,
    });
  }, []);

  const broadcastCursor = useCallback(
    (cell: GridCoord | null) => {
      const awareness = awarenessRef.current;
      if (!awareness) return;
      cursorPendingRef.current = cell;
      if (!cell) {
        if (cursorTimerRef.current !== null) {
          clearTimeout(cursorTimerRef.current);
          cursorTimerRef.current = null;
        }
        flushCursor();
        return;
      }
      const elapsed = performance.now() - cursorSentAtRef.current;
      if (elapsed >= CURSOR_BROADCAST_MS) {
        if (cursorTimerRef.current !== null) {
          clearTimeout(cursorTimerRef.current);
          cursorTimerRef.current = null;
        }
        flushCursor();
        return;
      }
      if (cursorTimerRef.current === null) {
        cursorTimerRef.current = setTimeout(flushCursor, CURSOR_BROADCAST_MS - elapsed);
      }
    },
    [flushCursor]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (cursorTimerRef.current !== null) {
        clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = null;
      }
    };
  }, []);

  dispatchRef.current = dispatch;
  dispatchBatchRef.current = dispatchBatch;

  const publishDeck = (deck: VillageDeckState) => {
    deckRef.current = deck;
    const key = deckPublishKey(deck);
    if (key === lastDeckKeyRef.current) return;
    lastDeckKeyRef.current = key;
    setDeckState(deck);
  };

  const maybeSelectDrawn = (before: VillageDeckState, next: VillageDeckState) => {
    if (selectedCardIdRef.current !== null) return;
    const previousIds = new Set(before.hand.map((card) => card.id));
    const drawn = next.hand.find((card) => !previousIds.has(card.id));
    if (!drawn) return;
    selectedCardIdRef.current = drawn.id;
    setSelectedCardId(drawn.id);
  };

  const syncTimeFromDusk = (duskRemaining: number) => {
    if (worldRef.current.mode !== "flow") return;
    const desired = duskRemaining > 0 ? "dusk" : "day";
    if (worldRef.current.timeOfDay === desired) return;
    queueMicrotask(() => {
      if (!mountedRef.current || worldRef.current.mode !== "flow") return;
      const latest = deckRef.current.duskRemaining > 0 ? "dusk" : "day";
      if (worldRef.current.timeOfDay !== latest) {
        dispatchRef.current({ type: "set_time_of_day", timeOfDay: latest });
      }
    });
  };

  const isRoomLeader = (): boolean => {
    const awareness = awarenessRef.current;
    if (!awareness) return true;
    let lowest = awareness.clientID;
    awareness.getStates().forEach((_state, clientId) => {
      if (clientId < lowest) lowest = clientId;
    });
    return awareness.clientID === lowest;
  };

  resetDeckRef.current = () => {
    const nextSeed = nextDeckSeed(deckRef.current.seed);
    const fresh = createInitialDeckState(nextSeed);
    sharedDuskRef.current = 0;
    duskTickRef.current = 0;
    publishDeck(fresh);
    const first = fresh.hand[0]?.id ?? null;
    selectedCardIdRef.current = first;
    setSelectedCardId(first);
    simRef.current = { ...simRef.current, servedCount: 0 };
    setSimState(simRef.current);
    setDiagnostics(inspectVillageDiagnostics(worldRef.current, simRef.current));
    const ydoc = ydocRef.current;
    if (modeRef.current === "live" && syncedRef.current && ydoc) {
      updateVillageGameStateInYDoc(
        ydoc,
        {
          deckSeed: nextSeed,
          drawCursor: fresh.drawCursor,
          servedCount: 0,
          cardsPlayed: 0,
          duskRemaining: 0,
          cycleCount: 0,
        },
        GAME_ORIGIN
      );
    }
  };

  mirrorGameRef.current = (game: VillageRoomGameState) => {
    if (!mountedRef.current) return;
    const local = deckRef.current;
    if (game.deckSeed !== local.seed) {
      const fresh = createInitialDeckState(game.deckSeed);
      fresh.cardsPlayed = game.cardsPlayed;
      fresh.duskRemaining = game.duskRemaining;
      fresh.cycleCount = game.cycleCount;
      fresh.drawCursor = Math.max(fresh.drawCursor, game.drawCursor);
      sharedDuskRef.current = game.duskRemaining;
      publishDeck(fresh);
      const first = fresh.hand[0]?.id ?? null;
      if (selectedCardIdRef.current !== first) {
        selectedCardIdRef.current = first;
        setSelectedCardId(first);
      }
      if (simRef.current.servedCount !== game.servedCount) {
        simRef.current = { ...simRef.current, servedCount: game.servedCount };
        setSimState(simRef.current);
        setDiagnostics(inspectVillageDiagnostics(worldRef.current, simRef.current));
      }
      syncTimeFromDusk(game.duskRemaining);
      return;
    }

    if (game.servedCount > simRef.current.servedCount) {
      simRef.current = {
        ...simRef.current,
        servedCount: Math.max(simRef.current.servedCount, game.servedCount),
      };
      setSimState(simRef.current);
      setDiagnostics(inspectVillageDiagnostics(worldRef.current, simRef.current));
    }

    const previousShared = sharedDuskRef.current;
    sharedDuskRef.current = game.duskRemaining;
    const duskEndedNow = previousShared > 0 && game.duskRemaining === 0;
    let next = local;
    if (duskEndedNow) {
      const span = Math.max(local.duskRemaining, 0.001);
      const finished = advanceDeckState(
        { ...local, duskRemaining: span },
        simRef.current.servedCount,
        span
      ).deck;
      next = {
        ...finished,
        duskRemaining: 0,
        cardsPlayed: Math.max(finished.cardsPlayed, game.cardsPlayed),
        cycleCount: Math.max(finished.cycleCount, game.cycleCount),
        drawCursor: Math.max(finished.drawCursor, game.drawCursor),
      };
    } else if (
      game.drawCursor !== local.drawCursor ||
      game.cardsPlayed !== local.cardsPlayed ||
      game.cycleCount !== local.cycleCount ||
      game.duskRemaining !== local.duskRemaining
    ) {
      next = {
        ...local,
        drawCursor: Math.max(local.drawCursor, game.drawCursor),
        cardsPlayed: Math.max(local.cardsPlayed, game.cardsPlayed),
        cycleCount: Math.max(local.cycleCount, game.cycleCount),
        duskRemaining: game.duskRemaining,
      };
    }

    if (next !== local) {
      publishDeck(next);
      maybeSelectDrawn(local, next);
    }
    syncTimeFromDusk(deckRef.current.duskRemaining);
  };

  advanceDeckRef.current = (simDt: number) => {
    if (!mountedRef.current || worldRef.current.mode !== "flow") return;
    const before = deckRef.current;
    const { deck: advanced, duskEnded } = advanceDeckState(
      before,
      simRef.current.servedCount,
      simDt
    );
    const ydoc = ydocRef.current;
    const live = modeRef.current === "live" && syncedRef.current && ydoc !== null;
    const leader = isRoomLeader();
    let nextDeck = advanced;
    let ended = duskEnded;
    if (live && !leader) {
      nextDeck = {
        ...advanced,
        duskRemaining: before.duskRemaining,
        cycleCount: before.cycleCount,
      };
      ended = false;
    }
    maybeSelectDrawn(before, nextDeck);
    publishDeck(nextDeck);

    if (ended) {
      duskTickRef.current = 0;
      sharedDuskRef.current = 0;
      if (live && ydoc) {
        updateVillageGameStateInYDoc(
          ydoc,
          { duskRemaining: 0, cycleCount: nextDeck.cycleCount },
          GAME_ORIGIN
        );
      }
      dispatchRef.current({ type: "set_time_of_day", timeOfDay: "day" });
      return;
    }

    if (live && leader && ydoc && nextDeck.duskRemaining > 0) {
      duskTickRef.current += simDt;
      if (duskTickRef.current >= DUSK_SYNC_SEC) {
        duskTickRef.current = 0;
        updateVillageGameStateInYDoc(
          ydoc,
          { duskRemaining: nextDeck.duskRemaining, cycleCount: nextDeck.cycleCount },
          GAME_ORIGIN
        );
      }
      return;
    }
    duskTickRef.current = 0;
  };

  useEffect(() => {
    let cancelled = false;
    sessionGenRef.current += 1;
    sessionRef.current = null;
    undoStackRef.current = [];
    redoStackRef.current = [];
    pendingGroupsRef.current = [];
    redoGroupsRef.current = [];
    syncedRef.current = false;
    ydocRef.current = null;
    undoManagerRef.current = null;
    awarenessRef.current = null;
    const openingDeck = createInitialDeckState();
    sharedDuskRef.current = 0;
    duskTickRef.current = 0;
    deckRef.current = openingDeck;
    lastDeckKeyRef.current = deckPublishKey(openingDeck);
    setDeckState(openingDeck);
    selectedCardIdRef.current = null;
    setSelectedCardId(null);

    const clearRoom = () => {
      setPeerCursors([]);
      setPeerCount(1);
      publishHistory();
    };

    if (!roomId) {
      modeRef.current = "solo";
      commitWorld(createFlowStarter());
      resetSim();
      setConnectionStatus("local");
      clearRoom();
      return () => {
        cancelled = true;
        sessionGenRef.current += 1;
        sessionRef.current = null;
      };
    }

    modeRef.current = "live";
    commitWorld(createFlowStarter());
    resetSim();
    clearRoom();

    const ydoc = new Y.Doc();
    const undoManager = new Y.UndoManager(ydoc, {
      captureTimeout: 500,
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    ydocRef.current = ydoc;
    undoManagerRef.current = undoManager;
    identityRef.current = identityFor(ydoc.clientID);

    const root = ydoc.getMap(YJS_VILLAGE_ROOT);
    const onDeep = () => {
      if (cancelled || !syncedRef.current) return;
      const next = readVillageWorldFromYDoc(ydoc);
      if (next) commitWorld(next);
      mirrorGameRef.current(readVillageGameStateFromYDoc(ydoc));
    };
    root.observeDeep(onDeep);

    const onStack = () => {
      if (!cancelled) publishHistory();
    };
    undoManager.on("stack-item-added", onStack);
    undoManager.on("stack-item-popped", onStack);
    undoManager.on("stack-item-updated", onStack);
    undoManager.on("stack-cleared", onStack);

    const seedFlowRoomIfEmpty = () => {
      if (readVillageWorldFromYDoc(ydoc)) return;
      writeVillageWorldToYDoc(ydoc, createFlowStarter());
      updateVillageGameStateInYDoc(
        ydoc,
        {
          deckSeed: 42,
          drawCursor: VILLAGE_HAND_SIZE,
          servedCount: 0,
          cardsPlayed: 0,
          duskRemaining: 0,
          cycleCount: 0,
        },
        GAME_ORIGIN
      );
    };

    const adoptLocalDoc = () => {
      if (cancelled) return;
      syncedRef.current = true;
      seedFlowRoomIfEmpty();
      const next = readVillageWorldFromYDoc(ydoc) ?? createFlowStarter();
      commitWorld(next);
      resetSim();
      mirrorGameRef.current(readVillageGameStateFromYDoc(ydoc));
      setConnectionStatus("local");
      publishHistory();
    };

    let provider: WebsocketProvider | null = null;
    let detachProvider: (() => void) | null = null;
    let detachUpdate: (() => void) | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const wsUrl = readWsUrl();

    const publishPeers = () => {
      const awareness = awarenessRef.current;
      if (!awareness || cancelled) return;
      const peers: VillagePeerCursor[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId === awareness.clientID) return;
        const cursor = readCursor(state);
        if (!cursor) return;
        const name =
          typeof state.name === "string"
            ? state.name
            : cursor.name ?? "Friend";
        const color =
          typeof state.color === "string"
            ? state.color
            : cursor.color ?? "#e07a5f";
        peers.push({ clientId, name, color, gx: cursor.gx, gz: cursor.gz });
      });
      peers.sort((a, b) => a.clientId - b.clientId);
      setPeerCursors((current) => (samePeers(current, peers) ? current : peers));
      const nextCount = Math.max(1, awareness.getStates().size);
      setPeerCount((current) => (current === nextCount ? current : nextCount));
    };

    if (!wsUrl) {
      adoptLocalDoc();
    } else {
      setConnectionStatus("connecting");
      let activated = false;
      let wsConnected = false;

      const activateDoc = () => {
        if (cancelled || activated) return;
        activated = true;
        if (fallbackTimer !== null) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }

        const queued = pendingGroupsRef.current.map((group) => group.slice());
        const open = sessionRef.current;
        if (open && open.via === "local" && open.commands.length > 0) {
          queued.push(open.commands.slice());
        }
        sessionGenRef.current += 1;
        sessionRef.current = null;
        undoStackRef.current = [];
        redoStackRef.current = [];
        pendingGroupsRef.current = [];
        redoGroupsRef.current = [];
        syncedRef.current = true;
        seedFlowRoomIfEmpty();

        let loadedPreset = false;
        for (const group of queued) {
          if (group.length === 0) continue;
          if (group.some((command) => command.type === "load_preset")) loadedPreset = true;
          for (const command of group) {
            applyVillageCommandToYDoc(ydoc, command, LOCAL_ORIGIN);
          }
          undoManager.stopCapturing();
        }
        trimUndoManager(undoManager);
        const next = readVillageWorldFromYDoc(ydoc) ?? createFlowStarter();
        commitWorld(next);
        resetSim();
        if (loadedPreset) {
          resetDeckRef.current();
        } else {
          mirrorGameRef.current(readVillageGameStateFromYDoc(ydoc));
        }
        setConnectionStatus(wsConnected ? "connected" : "local-tabs");
        publishHistory();
      };

      const onDocUpdate = (_update: Uint8Array, origin: unknown) => {
        if (cancelled || activated) return;
        if (origin === LOCAL_ORIGIN || origin === GAME_ORIGIN || origin === undoManager) return;
        activateDoc();
      };
      ydoc.on("update", onDocUpdate);
      detachUpdate = () => {
        ydoc.off("update", onDocUpdate);
      };

      try {
        provider = new WebsocketProvider(wsUrl, roomId, ydoc, {
          connect: true,
          disableBc: false,
        });
      } catch {
        provider = null;
      }

      if (!provider) {
        detachUpdate();
        detachUpdate = null;
        adoptLocalDoc();
      } else {
        const awareness = provider.awareness as unknown as VillageAwareness;
        awarenessRef.current = awareness;
        const onAwareness = () => {
          if (!cancelled) publishPeers();
        };
        awareness.on("change", onAwareness);
        awareness.setLocalState({
          name: identityRef.current.name,
          color: identityRef.current.color,
          villageCursor: null,
        });
        publishPeers();

        const onStatus = (event: { status?: string }) => {
          if (cancelled) return;
          wsConnected = event.status === "connected";
          if (!activated) {
            setConnectionStatus("connecting");
            return;
          }
          setConnectionStatus(wsConnected ? "connected" : "local-tabs");
        };
        const onSync = (isSynced: boolean) => {
          if (cancelled || !isSynced) return;
          wsConnected = true;
          if (activated) {
            setConnectionStatus("connected");
            return;
          }
          activateDoc();
        };

        provider.on("status", onStatus);
        provider.on("sync", onSync);
        const liveProvider = provider;
        detachProvider = () => {
          liveProvider.off("status", onStatus);
          liveProvider.off("sync", onSync);
          awareness.off("change", onAwareness);
          awareness.setLocalState(null);
        };
        fallbackTimer = setTimeout(() => {
          fallbackTimer = null;
          activateDoc();
        }, CONNECT_FALLBACK_MS);
        if (provider.synced) onSync(true);
      }
    }

    return () => {
      cancelled = true;
      sessionGenRef.current += 1;
      sessionRef.current = null;
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      root.unobserveDeep(onDeep);
      detachUpdate?.();
      detachProvider?.();
      if (provider) {
        provider.destroy();
      }
      undoManager.destroy();
      ydoc.destroy();
      if (ydocRef.current === ydoc) ydocRef.current = null;
      if (undoManagerRef.current === undoManager) undoManagerRef.current = null;
      awarenessRef.current = null;
    };
  }, [roomId, commitWorld, publishHistory, resetSim]);

  useEffect(() => {
    setDiagnostics(inspectVillageDiagnostics(world, simRef.current));
  }, [world]);

  useEffect(() => {
    if (speed === 0 || typeof requestAnimationFrame !== "function") return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const currentSpeed = speedRef.current;
      if (currentSpeed > 0) {
        const simDt = dt * currentSpeed;
        stepSim(simDt);
        advanceDeckRef.current(simDt);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [speed, stepSim]);

  const features = useMemo(() => deriveVillageFeatures(world), [world]);
  const selectedCard = useMemo(() => {
    if (!selectedCardId) return null;
    return deckState.hand.find((card) => card.id === selectedCardId) ?? null;
  }, [deckState, selectedCardId]);
  const validCardCells = useMemo(() => {
    const cells = new Set<string>();
    if (world.mode !== "flow" || !selectedCard) return cells;
    for (const cell of getValidCellsForCard(world, selectedCard)) {
      cells.add(tileKey(cell.gx, cell.gz));
    }
    return cells;
  }, [world, selectedCard]);

  const selectCard = useCallback((cardId: string | null) => {
    selectedCardIdRef.current = cardId;
    setSelectedCardId(cardId);
  }, []);

  const playCardAt = useCallback((cell: GridCoord): boolean => {
    const cardId = selectedCardIdRef.current;
    if (!cardId) return false;
    const deck = deckRef.current;
    const card = deck.hand.find((entry) => entry.id === cardId) ?? null;
    const worldNow = worldRef.current;
    if (!card || !isValidCardPlacement(worldNow, card, cell)) return false;
    const commands = buildCommandsForCardPlacement(worldNow, card, cell);
    if (commands.length === 0) return false;
    dispatchBatchRef.current(commands);
    const consumed = consumeCardCharge(deck, card.id);
    const nextDeck = consumed.deck;
    let nextSelected = selectedCardIdRef.current;
    if (consumed.cardCompleted) {
      nextSelected = nextDeck.hand[0]?.id ?? null;
    }
    if (consumed.triggeredDusk) sharedDuskRef.current = nextDeck.duskRemaining;
    deckRef.current = nextDeck;
    const key = deckPublishKey(nextDeck);
    if (key !== lastDeckKeyRef.current) {
      lastDeckKeyRef.current = key;
      setDeckState(nextDeck);
    }
    if (nextSelected !== selectedCardIdRef.current) {
      selectedCardIdRef.current = nextSelected;
      setSelectedCardId(nextSelected);
    }
    const ydoc = ydocRef.current;
    const live = modeRef.current === "live" && syncedRef.current && ydoc !== null;
    if (live && ydoc) {
      updateVillageGameStateInYDoc(
        ydoc,
        consumed.triggeredDusk
          ? { cardsPlayed: nextDeck.cardsPlayed, duskRemaining: nextDeck.duskRemaining }
          : { cardsPlayed: nextDeck.cardsPlayed },
        GAME_ORIGIN
      );
    }
    if (consumed.triggeredDusk) {
      dispatchRef.current({ type: "set_time_of_day", timeOfDay: "dusk" });
    }
    return true;
  }, []);

  const cycleCard = useCallback((cardId: string) => {
    const deck = deckRef.current;
    const ydoc = ydocRef.current;
    const live = modeRef.current === "live" && syncedRef.current && ydoc !== null;
    let next: VillageDeckState;
    if (live && ydoc) {
      const index = deck.hand.findIndex((card) => card.id === cardId);
      if (index < 0) return;
      const claimed = claimNextDeckCursorInYDoc(ydoc, 1, GAME_ORIGIN);
      const hand = deck.hand.slice();
      hand[index] = drawNextVillageCard(claimed.seed, claimed.startCursor);
      next = {
        ...deck,
        hand,
        drawCursor: Math.max(deck.drawCursor, claimed.startCursor + 1),
      };
    } else {
      next = cycleCardInHand(deck, cardId);
      if (next === deck) return;
    }
    deckRef.current = next;
    const key = deckPublishKey(next);
    if (key !== lastDeckKeyRef.current) {
      lastDeckKeyRef.current = key;
      setDeckState(next);
    }
    if (selectedCardIdRef.current === cardId) {
      const index = deck.hand.findIndex((card) => card.id === cardId);
      const replacement = next.hand[index];
      if (replacement) {
        selectedCardIdRef.current = replacement.id;
        setSelectedCardId(replacement.id);
      }
    }
  }, []);

  const setTool = useCallback((next: VillageTool) => setToolState(next), []);
  const setBuildKind = useCallback((next: VillageBuildingKind) => setBuildKindState(next), []);
  const setBuildColor = useCallback((next: VillageColorId) => setBuildColorState(next), []);
  const setTerraBrush = useCallback((next: VillageTerraBrush) => setTerraBrushState(next), []);
  const setSpeed = useCallback((next: VillageSimSpeed) => {
    speedRef.current = next;
    setSpeedState(next);
  }, []);
  const setHoveredCell = useCallback((cell: GridCoord | null) => setHoveredCellState(cell), []);

  return {
    world,
    features,
    simState,
    simStateRef: simRef,
    diagnostics,
    tool,
    setTool,
    buildKind,
    setBuildKind,
    buildColor,
    setBuildColor,
    terraBrush,
    setTerraBrush,
    speed,
    setSpeed,
    hoveredCell,
    setHoveredCell,
    broadcastCursor,
    peerCursors,
    peerCount,
    connectionStatus,
    canUndo: undoDepth > 0,
    canRedo: redoDepth > 0,
    dispatch,
    dispatchBatch,
    undo,
    redo,
    stepSim,
    deckState,
    selectedCardId,
    selectCard,
    selectedCard,
    validCardCells,
    playCardAt,
    cycleCard,
  };
};
