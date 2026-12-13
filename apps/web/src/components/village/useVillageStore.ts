import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import {
  advanceDeckState,
  applyDawnBoon,
  applyVillageCommand,
  applyVillageCommandToYDoc,
  buildCommandsForCardPlacement,
  buildVillagePathGraph,
  canAffordCard,
  claimNextDeckCursorInYDoc,
  consumeCardCharge,
  createInitialDeckState,
  createVillageSimState,
  cycleCardInHand,
  deriveVillageFeatures,
  drawNextVillageCard,
  DUSK_CLEAR_SETTLE_SEC,
  DUSK_MAX_DURATION_SEC,
  getBuildingAt,
  getBuildingSpec,
  getDawnBoonChoices,
  getDawnCoinBreakdown,
  getFortificationBonus,
  getNewlyUnlockedAtDawn,
  getPlayKitCost,
  getUnlockedPlayKit,
  getValidCellsForCard,
  inspectVillageDiagnostics,
  isDuskWaveCleared,
  isValidCardPlacement,
  PAID_CYCLE_COST,
  RUN_VICTORY_DAWN,
  readVillageGameStateFromYDoc,
  readVillageWorldFromYDoc,
  spendCoins,
  stepVillageSim,
  tileKey,
  updateVillageGameStateInYDoc,
  VILLAGE_COLORS,
  VILLAGE_HAND_SIZE,
  writeVillageWorldToYDoc,
  YJS_VILLAGE_ROOT,
  type DerivedVillageFeatures,
  type GridCoord,
  type VillageBuildingKind,
  type VillageCard,
  type VillageCardKind,
  type VillageColorId,
  type VillageCommand,
  type VillageDawnBoon,
  type VillageDawnBoonId,
  type VillageDeckState,
  type VillageDiagnostics,
  type VillageRoomGameState,
  type VillageSimState,
  type VillageWorld,
} from "@blocks/core";
import {
  cloneVillage,
  CONNECT_FALLBACK_MS,
  createFlowStarter,
  CURSOR_BROADCAST_MS,
  deckPublishKey,
  DIAGNOSTIC_PUBLISH_MS,
  DUSK_SYNC_SEC,
  GAME_ORIGIN,
  identityFor,
  LOCAL_ORIGIN,
  nextDeckSeed,
  readCursor,
  readWsUrl,
  samePeers,
  sameVillage,
  SIM_PUBLISH_MS,
  trimGroups,
  trimSnapshots,
  trimUndoManager,
  type HistorySession,
  type VillageAwareness,
  type VillageConnectionStatus,
  type VillageDawnBanner,
  type VillagePeerCursor,
  type VillageSimSpeed,
  type VillageTerraBrush,
  type VillageTool,
} from "@/components/village/villageSyncHelpers";

export type {
  VillageConnectionStatus,
  VillageDawnBanner,
  VillagePeerCursor,
  VillageSimSpeed,
  VillageTerraBrush,
  VillageTool,
};

const DAWN_BANNER_MS = 4500;
const BREACH_BANNER_MS = 4500;

export type VillageBreachBanner = {
  id: string;
  gx: number;
  gz: number;
  buildingKind: VillageBuildingKind;
  heartsLeft: number;
};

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
  /** Thronefall-style unlocked build kit for Play mode (grows across Dawns). */
  playKitCards: VillageCard[];
  selectedCardId: string | null;
  selectCard: (cardId: string | null) => void;
  selectedCard: VillageCard | null;
  /** `tileKey(gx, gz)` cells where the selected Flow card may be placed. */
  validCardCells: Set<string>;
  playCardAt: (cell: GridCoord) => boolean;
  cycleCard: (cardId: string) => void;
  /** Building, bridge, or road chosen in Play. */
  inspectedCell: GridCoord | null;
  setInspectedCell: (cell: GridCoord | null) => void;
  /** Spend Coins to raise a building to level 2. Returns false when it cannot. */
  upgradeBuildingAt: (cell: GridCoord) => boolean;
  /** Set when a Dusk Tide ends. Clears itself after a few seconds. */
  dawnBanner: VillageDawnBanner | null;
  /** Set when a raider breaches a building. Clears itself after a few seconds. */
  breachBanner: VillageBreachBanner | null;
  /** Start Dusk immediately. The wave runs until it clears, or until the 45s ceiling. */
  ringDuskBell: () => void;
  /** Two Dawn gifts offered when a Dusk tide ends, until the player picks one. */
  dawnBoonChoices: [VillageDawnBoon, VillageDawnBoon] | null;
  /** Apply one Dawn gift and resume the run. */
  pickDawnBoon: (boonId: VillageDawnBoonId) => void;
  /** True on the Solstice Dawn until the player continues or starts a new village. */
  victoryReached: boolean;
  /** True after Solstice Victory once the player chooses to keep building. */
  endlessMode: boolean;
  /** Leave the Solstice Victory modal, then offer this Dawn's boons. */
  continueEndless: () => void;
  /** Reload Willow Bend in Play and start a fresh run. */
  restartPlayRun: () => void;
}

const alignCoinStack = (coins: number[], worlds: readonly VillageWorld[]) => {
  if (coins.length > worlds.length) {
    coins.splice(0, coins.length - worlds.length);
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
  const [inspectedCell, setInspectedCellState] = useState<GridCoord | null>(null);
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
  const [dawnBanner, setDawnBanner] = useState<VillageDawnBanner | null>(null);
  const [breachBanner, setBreachBanner] = useState<VillageBreachBanner | null>(null);
  const [dawnBoonChoices, setDawnBoonChoices] = useState<
    [VillageDawnBoon, VillageDawnBoon] | null
  >(null);
  const [victoryReached, setVictoryReached] = useState(false);
  const [endlessMode, setEndlessMode] = useState(false);
  const dawnBoonChoicesRef = useRef<[VillageDawnBoon, VillageDawnBoon] | null>(null);
  const victoryReachedRef = useRef(false);
  const endlessModeRef = useRef(false);
  const pendingVictoryBoonsRef = useRef<[VillageDawnBoon, VillageDawnBoon] | null>(null);

  const worldRef = useRef(world);
  worldRef.current = world;
  const simRef = useRef(simState);
  // World edits replace the snapshot. Reuse the graph and its local approach
  // cache between edits, including when multiple ticks run before a render.
  const routesRef = useRef<{world:VillageWorld;graph:ReturnType<typeof buildVillagePathGraph>} | null>(null);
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
  const undoCoinsRef = useRef<number[]>([]);
  const redoCoinsRef = useRef<number[]>([]);
  /** Coins before a Play spend, read when the local history session opens. */
  const pendingUndoCoinsRef = useRef<number | null>(null);
  const openSessionCoinsRef = useRef<number | null>(null);
  const duskClearTimerRef = useRef(0);
  const publishDeckRef = useRef<(deck: VillageDeckState) => void>(() => {});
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
  const dawnClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breachClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announcedBreachIdsRef = useRef(new Set<string>());
  const resetBreachAlertRef = useRef<() => void>(() => {});
  const celebrateDawnRef = useRef<
    (cycle: number, fortBonus: number, coinsEarned: number) => void
  >(() => {});

  celebrateDawnRef.current = (cycle, fortBonus, coinsEarned) => {
    setDawnBanner({
      cycle,
      fortBonus,
      coinsEarned,
      unlockedKinds: getNewlyUnlockedAtDawn(cycle),
      reachedGoal: false,
      at: performance.now(),
    });
    if (dawnClearRef.current !== null) clearTimeout(dawnClearRef.current);
    dawnClearRef.current = setTimeout(() => {
      dawnClearRef.current = null;
      if (mountedRef.current) setDawnBanner(null);
    }, DAWN_BANNER_MS);
  };

  const commitWorld = useCallback((next: VillageWorld) => {
    worldRef.current = next;
    setWorld(next);
  }, []);

  const resetBreachAlert = () => {
    if (breachClearRef.current !== null) {
      clearTimeout(breachClearRef.current);
      breachClearRef.current = null;
    }
    announcedBreachIdsRef.current.clear();
    setBreachBanner(null);
  };
  resetBreachAlertRef.current = resetBreachAlert;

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
    resetBreachAlertRef.current();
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
      const priorBreachIds = new Set(
        (simRef.current.combat.recentBreaches ?? []).map((entry) => entry.id)
      );
      const snapshot=worldRef.current;
      if(routesRef.current?.world!==snapshot){
        routesRef.current={world:snapshot,graph:buildVillagePathGraph(snapshot)};
      }
      simRef.current = stepVillageSim(simRef.current, snapshot, dt, routesRef.current.graph);
      const afterServed = simRef.current.servedCount;
      if (worldRef.current.mode === "flow") {
        let newest: (typeof simRef.current.combat.recentBreaches)[number] | null = null;
        for (const entry of simRef.current.combat.recentBreaches ?? []) {
          if (priorBreachIds.has(entry.id) || announcedBreachIdsRef.current.has(entry.id)) {
            continue;
          }
          announcedBreachIdsRef.current.add(entry.id);
          newest = entry;
        }
        if (newest) {
          const breachId = newest.id;
          setBreachBanner({
            id: breachId,
            gx: newest.gx,
            gz: newest.gz,
            buildingKind: newest.buildingKind,
            heartsLeft: simRef.current.combat.villageHearts,
          });
          if (breachClearRef.current !== null) clearTimeout(breachClearRef.current);
          breachClearRef.current = setTimeout(() => {
            breachClearRef.current = null;
            if (!mountedRef.current) return;
            setBreachBanner((current) => (current?.id === breachId ? null : current));
          }, BREACH_BANNER_MS);
        }
      }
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
    const coinsBefore = openSessionCoinsRef.current;
    openSessionCoinsRef.current = null;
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
    undoCoinsRef.current.push(coinsBefore ?? deckRef.current.coins);
    trimSnapshots(undoStackRef.current);
    alignCoinStack(undoCoinsRef.current, undoStackRef.current);
    redoStackRef.current = [];
    redoCoinsRef.current = [];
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
      if (
        commands.some(
          (command) =>
            command.type === "load_preset" ||
            (command.type === "set_mode" && command.mode === "sandbox")
        )
      ) {
        resetBreachAlertRef.current();
      }
      const live = modeRef.current === "live";
      const manager = undoManagerRef.current;
      const ydoc = ydocRef.current;
      const via: HistorySession["via"] =
        live && syncedRef.current && ydoc && manager ? "ydoc" : "local";

      if (!sessionRef.current) {
        sessionGenRef.current += 1;
        const generation = sessionGenRef.current;
        openSessionCoinsRef.current =
          pendingUndoCoinsRef.current !== null
            ? pendingUndoCoinsRef.current
            : deckRef.current.coins;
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

  const playHistoryLocked = () =>
    worldRef.current.mode === "flow" && worldRef.current.timeOfDay === "dusk";

  const restorePlayCoins = (coins: number) => {
    if (worldRef.current.mode !== "flow") return;
    publishDeckRef.current({ ...deckRef.current, coins });
  };

  const undo = useCallback(() => {
    if (!mountedRef.current || playHistoryLocked()) return;
    const manager = undoManagerRef.current;
    if (modeRef.current === "live" && syncedRef.current && manager) {
      manager.undo();
      trimUndoManager(manager);
      publishHistory();
      return;
    }
    const snapshot = undoStackRef.current.pop();
    if (!snapshot) return;
    const coins = undoCoinsRef.current.pop();
    redoStackRef.current.push(cloneVillage(worldRef.current));
    if (typeof coins === "number") {
      redoCoinsRef.current.push(deckRef.current.coins);
      restorePlayCoins(coins);
    }
    if (modeRef.current === "live") {
      const group = pendingGroupsRef.current.pop();
      if (group) redoGroupsRef.current.push(group);
    }
    commitWorld(snapshot);
    publishHistory();
  }, [commitWorld, publishHistory]);

  const redo = useCallback(() => {
    if (!mountedRef.current || playHistoryLocked()) return;
    const manager = undoManagerRef.current;
    if (modeRef.current === "live" && syncedRef.current && manager) {
      manager.redo();
      trimUndoManager(manager);
      publishHistory();
      return;
    }
    const snapshot = redoStackRef.current.pop();
    if (!snapshot) return;
    const coins = redoCoinsRef.current.pop();
    undoStackRef.current.push(cloneVillage(worldRef.current));
    if (typeof coins === "number") {
      undoCoinsRef.current.push(deckRef.current.coins);
      alignCoinStack(undoCoinsRef.current, undoStackRef.current);
      restorePlayCoins(coins);
    }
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
      if (dawnClearRef.current !== null) {
        clearTimeout(dawnClearRef.current);
        dawnClearRef.current = null;
      }
      if (breachClearRef.current !== null) {
        clearTimeout(breachClearRef.current);
        breachClearRef.current = null;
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
  publishDeckRef.current = publishDeck;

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
    selectedCardIdRef.current = null;
    setSelectedCardId(null);
    setInspectedCellState(null);
    resetBreachAlertRef.current();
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
          dayElapsed: 0,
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
    const leader = isRoomLeader();
    if (game.deckSeed !== local.seed) {
      const fresh = createInitialDeckState(game.deckSeed);
      fresh.cardsPlayed = game.cardsPlayed;
      fresh.dayElapsed = game.dayElapsed;
      fresh.duskRemaining = game.duskRemaining;
      fresh.cycleCount = game.cycleCount;
      fresh.drawCursor = Math.max(fresh.drawCursor, game.drawCursor);
      sharedDuskRef.current = game.duskRemaining;
      publishDeck(fresh);
      selectedCardIdRef.current = null;
      setSelectedCardId(null);
      setInspectedCellState(null);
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
    const duskEndedNow = !leader && previousShared > 0 && game.duskRemaining === 0;
    const remoteBell = leader && local.duskRemaining <= 0 && game.duskRemaining > 0;
    let next = local;
    if (duskEndedNow) {
      const span = Math.max(local.duskRemaining, 0.001);
      const dawnCoins = getDawnCoinBreakdown(
        worldRef.current,
        simRef.current.combat.breachesThisWave,
        simRef.current.combat.ruinedBuildingIds
      ).total;
      const finished = advanceDeckState(
        { ...local, duskRemaining: span },
        simRef.current.servedCount,
        span,
        dawnCoins
      ).deck;
      next = {
        ...finished,
        dayElapsed: game.dayElapsed,
        duskRemaining: 0,
        cardsPlayed: Math.max(finished.cardsPlayed, game.cardsPlayed),
        cycleCount: Math.max(finished.cycleCount, game.cycleCount),
        drawCursor: Math.max(finished.drawCursor, game.drawCursor),
      };
      celebrateDawnRef.current(
        next.cycleCount,
        getFortificationBonus(worldRef.current),
        dawnCoins
      );
    } else if (!leader) {
      if (
        game.drawCursor !== local.drawCursor ||
        game.cardsPlayed !== local.cardsPlayed ||
        game.cycleCount !== local.cycleCount ||
        game.duskRemaining !== local.duskRemaining ||
        game.dayElapsed !== local.dayElapsed
      ) {
        next = {
          ...local,
          drawCursor: Math.max(local.drawCursor, game.drawCursor),
          cardsPlayed: Math.max(local.cardsPlayed, game.cardsPlayed),
          cycleCount: Math.max(local.cycleCount, game.cycleCount),
          dayElapsed: game.dayElapsed,
          duskRemaining: game.duskRemaining,
        };
      }
    } else if (remoteBell) {
      next = {
        ...local,
        drawCursor: Math.max(local.drawCursor, game.drawCursor),
        cardsPlayed: Math.max(local.cardsPlayed, game.cardsPlayed),
        cycleCount: Math.max(local.cycleCount, game.cycleCount),
        dayElapsed: game.dayElapsed,
        duskRemaining: game.duskRemaining,
      };
    } else if (
      game.drawCursor !== local.drawCursor ||
      game.cardsPlayed !== local.cardsPlayed ||
      game.cycleCount !== local.cycleCount
    ) {
      next = {
        ...local,
        drawCursor: Math.max(local.drawCursor, game.drawCursor),
        cardsPlayed: Math.max(local.cardsPlayed, game.cardsPlayed),
        cycleCount: Math.max(local.cycleCount, game.cycleCount),
      };
    }

    if (next !== local) {
      publishDeck(next);
    }
    syncTimeFromDusk(deckRef.current.duskRemaining);
  };

  advanceDeckRef.current = (simDt: number) => {
    if (!mountedRef.current || worldRef.current.mode !== "flow") return;
    const before = deckRef.current;
    const ydoc = ydocRef.current;
    const live = modeRef.current === "live" && syncedRef.current && ydoc !== null;
    const leader = !live || isRoomLeader();
    let stepDt = simDt;
    if (before.duskRemaining > 0) {
      if (isDuskWaveCleared(simRef.current.combat)) {
        duskClearTimerRef.current += simDt;
      } else {
        duskClearTimerRef.current = 0;
      }
      if (leader && duskClearTimerRef.current >= DUSK_CLEAR_SETTLE_SEC) {
        stepDt = before.duskRemaining;
        duskClearTimerRef.current = 0;
      }
    } else {
      duskClearTimerRef.current = 0;
    }
    const dawnIncome =
      before.duskRemaining > 0 && before.duskRemaining - stepDt <= 0
        ? getDawnCoinBreakdown(
            worldRef.current,
            simRef.current.combat.breachesThisWave,
            simRef.current.combat.ruinedBuildingIds
          ).total
        : undefined;
    const { deck: advanced, duskStarted, duskEnded } = advanceDeckState(
      before,
      simRef.current.servedCount,
      stepDt,
      dawnIncome
    );
    let nextDeck = advanced;
    let started = duskStarted;
    let ended = duskEnded;
    if (!leader) {
      nextDeck = {
        ...advanced,
        dayElapsed: before.dayElapsed,
        duskRemaining: before.duskRemaining,
        cycleCount: before.cycleCount,
        cyclesRemaining: before.cyclesRemaining,
      };
      started = false;
      ended = false;
    }
    publishDeck(nextDeck);

    if (!leader) return;

    if (started && worldRef.current.timeOfDay !== "dusk") {
      dispatchRef.current({ type: "set_time_of_day", timeOfDay: "dusk" });
    }

    let fortBonus = 0;
    if (ended) {
      duskTickRef.current = 0;
      sharedDuskRef.current = 0;
      fortBonus = getFortificationBonus(worldRef.current);
      if (fortBonus > 0) {
        simRef.current = {
          ...simRef.current,
          servedCount: simRef.current.servedCount + fortBonus,
        };
        setSimState(simRef.current);
        setDiagnostics(inspectVillageDiagnostics(worldRef.current, simRef.current));
      }
      celebrateDawnRef.current(
        nextDeck.cycleCount,
        fortBonus,
        dawnIncome ?? nextDeck.coins - before.coins
      );
      if (!simRef.current.combat.gameOver) {
        const choices = getDawnBoonChoices(nextDeck.seed, nextDeck.cycleCount);
        const victorious =
          nextDeck.cycleCount >= RUN_VICTORY_DAWN && !endlessModeRef.current;
        if (victorious) {
          pendingVictoryBoonsRef.current = choices;
          victoryReachedRef.current = true;
          setVictoryReached(true);
        } else {
          dawnBoonChoicesRef.current = choices;
          setDawnBoonChoices(choices);
        }
      }
      if (worldRef.current.timeOfDay !== "day") {
        dispatchRef.current({ type: "set_time_of_day", timeOfDay: "day" });
      }
    }

    if (!live || !ydoc) return;
    if (!started && !ended) {
      duskTickRef.current += simDt;
      if (duskTickRef.current < DUSK_SYNC_SEC) return;
    }
    duskTickRef.current = 0;
    updateVillageGameStateInYDoc(
      ydoc,
      ended && fortBonus > 0
        ? {
            dayElapsed: nextDeck.dayElapsed,
            duskRemaining: nextDeck.duskRemaining,
            cycleCount: nextDeck.cycleCount,
            servedCount: simRef.current.servedCount,
          }
        : {
            dayElapsed: nextDeck.dayElapsed,
            duskRemaining: nextDeck.duskRemaining,
            cycleCount: nextDeck.cycleCount,
          },
      GAME_ORIGIN
    );
  };

  useEffect(() => {
    let cancelled = false;
    setDawnBanner(null);
    resetBreachAlertRef.current();
    dawnBoonChoicesRef.current = null;
    setDawnBoonChoices(null);
    pendingVictoryBoonsRef.current = null;
    victoryReachedRef.current = false;
    setVictoryReached(false);
    endlessModeRef.current = false;
    setEndlessMode(false);
    duskClearTimerRef.current = 0;
    undoCoinsRef.current = [];
    redoCoinsRef.current = [];
    if (dawnClearRef.current !== null) {
      clearTimeout(dawnClearRef.current);
      dawnClearRef.current = null;
    }
    sessionGenRef.current += 1;
    sessionRef.current = null;
    undoStackRef.current = [];
    redoStackRef.current = [];
    undoCoinsRef.current = [];
    redoCoinsRef.current = [];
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
    setInspectedCellState(null);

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
          dayElapsed: 0,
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
        undoCoinsRef.current = [];
        redoCoinsRef.current = [];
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
    if (world.mode === "sandbox") resetBreachAlertRef.current();
  }, [world.mode]);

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
        const holdForBoon =
          modeRef.current === "solo" && dawnBoonChoicesRef.current !== null;
        const holdForDefeat =
          worldRef.current.mode === "flow" && simRef.current.combat.gameOver;
        const holdForVictory = victoryReachedRef.current;
        if (!holdForBoon && !holdForDefeat && !holdForVictory) {
          const simDt = dt * currentSpeed;
          stepSim(simDt);
          advanceDeckRef.current(simDt);
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [speed, stepSim]);

  const features = useMemo(() => deriveVillageFeatures(world), [world]);

  const playKitCards = useMemo<VillageCard[]>(() => {
    const unlocked = getUnlockedPlayKit(deckState.cycleCount);
    return unlocked.map((kind, index) => {
      const isBuilding =
        kind === "cottage" ||
        kind === "market" ||
        kind === "windmill" ||
        kind === "watchtower";
      const color = isBuilding
        ? VILLAGE_COLORS[(deckState.cardsPlayed + index) % VILLAGE_COLORS.length]
        : undefined;
      return {
        id: `kit_${kind}`,
        kind,
        ...(color ? { color } : {}),
        charges: 1,
        maxCharges: 1,
      };
    });
  }, [deckState.cardsPlayed, deckState.cycleCount]);

  const playKitCardsRef = useRef(playKitCards);
  playKitCardsRef.current = playKitCards;

  const selectedCard = useMemo(() => {
    if (!selectedCardId) return null;
    return (
      playKitCards.find((card) => card.id === selectedCardId) ??
      deckState.hand.find((card) => card.id === selectedCardId) ??
      null
    );
  }, [deckState, playKitCards, selectedCardId]);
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
    if (cardId !== null) setInspectedCellState(null);
  }, []);

  const playCardAt = useCallback((cell: GridCoord): boolean => {
    const cardId = selectedCardIdRef.current;
    if (!cardId) return false;
    const deck = deckRef.current;

    if (cardId.startsWith("kit_")) {
      const card = playKitCardsRef.current.find((entry) => entry.id === cardId) ?? null;
      if (!card) return false;
      const cost = getPlayKitCost(card.kind);
      if (deck.coins < cost) return false;
      const worldNow = worldRef.current;
      if (!isValidCardPlacement(worldNow, card, cell)) return false;
      const commands = buildCommandsForCardPlacement(worldNow, card, cell);
      if (commands.length === 0) return false;
      const spent = spendCoins(deck, cost);
      if (!spent) return false;
      pendingUndoCoinsRef.current = deck.coins;
      try {
        dispatchBatchRef.current(commands);
      } finally {
        pendingUndoCoinsRef.current = null;
      }

      const nextDeck: VillageDeckState = {
        ...spent,
        cardsPlayed: spent.cardsPlayed + 1,
      };
      // Keep single-tile terrain/road/wall brushes selected while affordable;
      // deselect structures after placing so you don't accidentally double-build.
      const isTileBrush =
        card.kind === "cobble_road" ||
        card.kind === "stone_wall" ||
        card.kind === "pine_grove" ||
        card.kind === "terrace_hill";
      if (!isTileBrush || nextDeck.coins < cost) {
        selectedCardIdRef.current = null;
        setSelectedCardId(null);
      }
      deckRef.current = nextDeck;
      const key = deckPublishKey(nextDeck);
      if (key !== lastDeckKeyRef.current) {
        lastDeckKeyRef.current = key;
        setDeckState(nextDeck);
      }
      const ydoc = ydocRef.current;
      if (modeRef.current === "live" && syncedRef.current && ydoc) {
        updateVillageGameStateInYDoc(
          ydoc,
          { cardsPlayed: nextDeck.cardsPlayed },
          GAME_ORIGIN
        );
      }
      return true;
    }

    const card = deck.hand.find((entry) => entry.id === cardId) ?? null;
    if (!card || !canAffordCard(deck, card)) return false;
    const worldNow = worldRef.current;
    if (!isValidCardPlacement(worldNow, card, cell)) return false;
    const commands = buildCommandsForCardPlacement(worldNow, card, cell);
    if (commands.length === 0) return false;
    pendingUndoCoinsRef.current = deck.coins;
    try {
      dispatchBatchRef.current(commands);
    } finally {
      pendingUndoCoinsRef.current = null;
    }
    const consumed = consumeCardCharge(deck, card.id);
    let nextDeck = consumed.deck;
    const ydoc = ydocRef.current;
    const live = modeRef.current === "live" && syncedRef.current && ydoc !== null;
    if (consumed.cardCompleted && live && ydoc) {
      const claimed = claimNextDeckCursorInYDoc(ydoc, 1, GAME_ORIGIN);
      const hand = nextDeck.hand.slice();
      const drawn = drawNextVillageCard(claimed.seed, claimed.startCursor);
      if (hand.length === 0) hand.push(drawn);
      else hand[hand.length - 1] = drawn;
      nextDeck = {
        ...nextDeck,
        hand,
        drawCursor: Math.max(nextDeck.drawCursor, claimed.startCursor + 1),
      };
    }
    let nextSelected = selectedCardIdRef.current;
    if (consumed.cardCompleted) {
      nextSelected = null;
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
      if (nextSelected) setInspectedCellState(null);
    }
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
    const useFree = deck.cyclesRemaining > 0;
    if (!useFree && deck.coins < PAID_CYCLE_COST) return;
    const index = deck.hand.findIndex((card) => card.id === cardId);
    if (index < 0) return;
    const ydoc = ydocRef.current;
    const live = modeRef.current === "live" && syncedRef.current && ydoc !== null;
    let next: VillageDeckState;
    if (live && ydoc) {
      const claimed = claimNextDeckCursorInYDoc(ydoc, 1, GAME_ORIGIN);
      const hand = deck.hand.slice();
      hand[index] = drawNextVillageCard(claimed.seed, claimed.startCursor);
      next = {
        ...deck,
        hand,
        drawCursor: Math.max(deck.drawCursor, claimed.startCursor + 1),
        cyclesRemaining: useFree ? deck.cyclesRemaining - 1 : deck.cyclesRemaining,
        coins: useFree ? deck.coins : deck.coins - PAID_CYCLE_COST,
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
      const replacement = next.hand[index];
      if (replacement) {
        selectedCardIdRef.current = replacement.id;
        setSelectedCardId(replacement.id);
        setInspectedCellState(null);
      }
    }
  }, []);

  const setInspectedCell = useCallback((cell: GridCoord | null) => {
    setInspectedCellState(cell);
  }, []);

  const upgradeBuildingAt = useCallback((cell: GridCoord): boolean => {
    const building = getBuildingAt(worldRef.current, cell.gx, cell.gz);
    if (!building || building.floors >= 2) return false;
    const spec = getBuildingSpec(building.kind);
    const coinsBefore = deckRef.current.coins;
    const spent = spendCoins(deckRef.current, spec.upgradeCost);
    if (!spent) return false;
    pendingUndoCoinsRef.current = coinsBefore;
    try {
      dispatchRef.current({
        type: "update_building",
        id: building.id,
        floors: 2,
      });
    } finally {
      pendingUndoCoinsRef.current = null;
    }
    deckRef.current = spent;
    const key = deckPublishKey(spent);
    if (key !== lastDeckKeyRef.current) {
      lastDeckKeyRef.current = key;
      setDeckState(spent);
    }
    return true;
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

  const pickDawnBoon = useCallback((boonId: VillageDawnBoonId) => {
    if (!mountedRef.current || dawnBoonChoicesRef.current === null) return;
    const result = applyDawnBoon(
      deckRef.current,
      simRef.current.combat,
      worldRef.current,
      boonId
    );
    deckRef.current = result.deck;
    const key = deckPublishKey(result.deck);
    if (key !== lastDeckKeyRef.current) {
      lastDeckKeyRef.current = key;
      setDeckState(result.deck);
    }
    simRef.current = { ...simRef.current, combat: result.combat };
    setSimState(simRef.current);
    setDiagnostics(inspectVillageDiagnostics(worldRef.current, simRef.current));
    lastSimPublishRef.current = performance.now();
    dawnBoonChoicesRef.current = null;
    setDawnBoonChoices(null);
  }, []);

  const continueEndless = useCallback(() => {
    if (!mountedRef.current || !victoryReachedRef.current) return;
    endlessModeRef.current = true;
    setEndlessMode(true);
    victoryReachedRef.current = false;
    setVictoryReached(false);
    const choices = pendingVictoryBoonsRef.current;
    pendingVictoryBoonsRef.current = null;
    if (choices) {
      dawnBoonChoicesRef.current = choices;
      setDawnBoonChoices(choices);
    }
  }, []);

  const restartPlayRun = useCallback(() => {
    if (!mountedRef.current) return;
    dawnBoonChoicesRef.current = null;
    setDawnBoonChoices(null);
    pendingVictoryBoonsRef.current = null;
    victoryReachedRef.current = false;
    setVictoryReached(false);
    endlessModeRef.current = false;
    setEndlessMode(false);
    duskClearTimerRef.current = 0;
    if (dawnClearRef.current !== null) {
      clearTimeout(dawnClearRef.current);
      dawnClearRef.current = null;
    }
    setDawnBanner(null);
    selectedCardIdRef.current = null;
    setSelectedCardId(null);
    setInspectedCellState(null);
    resetBreachAlertRef.current();
    setSpeed(1);
    const fresh = createFlowStarter();
    const ydoc = ydocRef.current;
    if (modeRef.current === "live" && ydoc) {
      writeVillageWorldToYDoc(ydoc, fresh);
    }
    commitWorld(fresh);
    resetDeckRef.current();
    resetSim();
  }, [commitWorld, resetSim, setSpeed]);

  const ringDuskBell = useCallback(() => {
    if (!mountedRef.current || worldRef.current.mode !== "flow") return;
    const current = deckRef.current;
    if (current.duskRemaining > 0) return;
    const next: VillageDeckState = {
      ...current,
      dayElapsed: 0,
      duskRemaining: DUSK_MAX_DURATION_SEC,
    };
    sharedDuskRef.current = DUSK_MAX_DURATION_SEC;
    duskTickRef.current = 0;
    duskClearTimerRef.current = 0;
    deckRef.current = next;
    const key = deckPublishKey(next);
    if (key !== lastDeckKeyRef.current) {
      lastDeckKeyRef.current = key;
      setDeckState(next);
    }
    const ydoc = ydocRef.current;
    if (modeRef.current === "live" && syncedRef.current && ydoc) {
      updateVillageGameStateInYDoc(
        ydoc,
        {
          dayElapsed: 0,
          duskRemaining: DUSK_MAX_DURATION_SEC,
          cycleCount: next.cycleCount,
        },
        GAME_ORIGIN
      );
    }
    if (worldRef.current.timeOfDay !== "dusk") {
      dispatchRef.current({ type: "set_time_of_day", timeOfDay: "dusk" });
    }
  }, []);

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
    canUndo: undoDepth > 0 && !(world.mode === "flow" && world.timeOfDay === "dusk"),
    canRedo: redoDepth > 0 && !(world.mode === "flow" && world.timeOfDay === "dusk"),
    dispatch,
    dispatchBatch,
    undo,
    redo,
    stepSim,
    deckState,
    playKitCards,
    selectedCardId,
    selectCard,
    selectedCard,
    validCardCells,
    playCardAt,
    cycleCard,
    inspectedCell,
    setInspectedCell,
    upgradeBuildingAt,
    dawnBanner,
    breachBanner,
    ringDuskBell,
    dawnBoonChoices,
    pickDawnBoon,
    victoryReached,
    endlessMode,
    continueEndless,
    restartPlayRun,
  };
};
