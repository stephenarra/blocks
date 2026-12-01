import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "@ui-sdk/react/button";
import {
  Hammer,
  PersonStanding,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import {
  applyCommand,
  CONTRAPTION_ARENA_MODE_ID,
  getGameEngine,
  getGameMode,
  GUIDE_RUNNER_MODE_ID,
  PARTY_HUB_MODE_ID,
  type BoltEvent,
  type Command,
  type CursorPose,
  type EntityPose,
  type Part,
  type PlayerRole,
  type RoomState,
  type SceneState,
  type ServerMessage,
} from "@blocks/core";
import { GameClient, type ConnectionStatus } from "@/lib/gameClient";
import {
  createLocalPartySession,
  LOCAL_PARTY_PLAYER_ID,
  localApplyWorldCommand,
  localResetRound,
  localSetMode,
  localSetRole,
  localStartRound,
  localSubmitAssembly,
  localSwapRoles,
  localTickTimers,
  localTriggerEvent,
  type LocalPartySession,
} from "@/lib/localPartyRoom";
import PartyBar, { type PartyBarProps } from "@/components/party/PartyBar";
import { LAST_PARTY_KEY } from "@/components/party/partyGames";
import PartyLobby from "@/components/party/PartyLobby";
import type { RunnerInputState } from "./PlayArenaCanvas";
import type {
  ArenaControlInput,
  ArenaHudState,
} from "./ContraptionArenaCanvas";

const PlayArenaCanvas = dynamic(() => import("./PlayArenaCanvas"), {
  ssr: false,
});
const ContraptionArenaCanvas = dynamic(
  () => import("./ContraptionArenaCanvas"),
  { ssr: false }
);
const PartySandboxWorkspace = dynamic(
  () => import("@/components/sandbox/SandboxWorkspace").then((module) => module.PartySandboxWorkspace),
  { ssr: false }
);
const DefenseArena = dynamic(
  () => import("@/components/defense/DefenseArena"),
  { ssr: false }
);
const ContraptionWorkshop = dynamic(() => import("./ContraptionWorkshop"), {
  ssr: false,
});

const ARCHITECT_COLORS = [
  "#EF4444",
  "#F97316",
  "#FACC15",
  "#22C55E",
  "#38BDF8",
  "#A855F7",
  "#F8FAFC",
];

export default function PlayWorkspace({
  code,
  initialMode,
}: {
  code: string;
  initialMode?: string;
}) {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [isLocalMode, setIsLocalMode] = useState(false);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [scene, setScene] = useState<SceneState>(() =>
    getGameMode(initialMode ?? PARTY_HUB_MODE_ID).createInitialScene()
  );
  const localSessionRef = useRef<LocalPartySession | null>(null);
  const isLocalModeRef = useRef(false);
  const connectedRef = useRef(false);
  const [activeColor, setActiveColor] = useState<string>(ARCHITECT_COLORS[0]!);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [arenaHud, setArenaHud] = useState<ArenaHudState>({
    hp: 100,
    maxHp: 100,
    eliminated: false,
    botHp: null,
  });

  const clientRef = useRef<GameClient | null>(null);
  const remotePosesRef = useRef<Map<string, EntityPose>>(new Map());
  const remoteCursorsRef = useRef<Map<string, CursorPose>>(new Map());
  const remoteBoltsRef = useRef<Array<{ playerId: string; bolt: BoltEvent }>>([]);
  const runnerInputRef = useRef<RunnerInputState>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
  });
  const arenaInputRef = useRef<ArenaControlInput>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    fire: false,
  });
  const appliedInitialModeRef = useRef(false);

  const syncLocalSession = useCallback((next: LocalPartySession) => {
    localSessionRef.current = next;
    isLocalModeRef.current = true;
    setIsLocalMode(true);
    setSelfId(LOCAL_PARTY_PLAYER_ID);
    setRoom(next.room);
    setScene(next.scene);
  }, []);

  const ensureLocalSession = useCallback((): LocalPartySession => {
    if (!localSessionRef.current) {
      localSessionRef.current = createLocalPartySession(code, initialMode);
    }
    return localSessionRef.current;
  }, [code, initialMode]);

  // 250ms UI clock for smooth countdown/round timer display + local fallback phase timers
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (isLocalModeRef.current && localSessionRef.current) {
        const next = localTickTimers(localSessionRef.current, now);
        if (next !== localSessionRef.current) {
          syncLocalSession(next);
        }
      }
    }, 250);
    return () => clearInterval(id);
  }, [syncLocalSession]);

  useEffect(() => {
    connectedRef.current = false;
    isLocalModeRef.current = false;
    localSessionRef.current = null;
    setIsLocalMode(false);

    const fallbackTimer = setTimeout(() => {
      if (!connectedRef.current && !isLocalModeRef.current) {
        syncLocalSession(createLocalPartySession(code, initialMode));
      }
    }, 1500);

    const handleMessage = (msg: ServerMessage) => {
      switch (msg.type) {
        case "welcome": {
          clearTimeout(fallbackTimer);
          connectedRef.current = true;
          isLocalModeRef.current = false;
          setIsLocalMode(false);
          setSelfId(msg.playerId);
          setRoom(msg.room);
          setScene(msg.scene);
          if (
            initialMode &&
            !appliedInitialModeRef.current &&
            msg.room.phase === "lobby" &&
            msg.room.roundNumber === 0 &&
            msg.room.modeId !== initialMode
          ) {
            appliedInitialModeRef.current = true;
            clientRef.current?.sendSetMode(initialMode);
          }
          break;
        }
        case "room_state": {
          setRoom(msg.room);
          break;
        }
        case "scene_reset": {
          setScene(msg.scene);
          remotePosesRef.current.clear();
          remoteCursorsRef.current.clear();
          break;
        }
        case "world_delta": {
          setScene((prev) => {
            const next: SceneState = {
              ...prev,
              parts: { ...prev.parts },
              assemblies: { ...prev.assemblies },
              layers: { ...prev.layers },
              layerOrder: [...prev.layerOrder],
            };
            const ids = msg.createdPartIds?.[Symbol.iterator]();
            applyCommand(next, msg.command, ids
              ? { generateId: () => ids.next().value! }
              : undefined);
            return next;
          });
          setRoom((prev) =>
            prev
              ? { ...prev, buildBudgetRemaining: msg.buildBudgetRemaining }
              : prev
          );
          break;
        }
        case "entity_pose": {
          remotePosesRef.current.set(msg.playerId, msg.pose);
          break;
        }
        case "cursor_pose": {
          remoteCursorsRef.current.set(msg.playerId, msg.cursor);
          break;
        }
        case "fire_bolt": {
          remoteBoltsRef.current.push({
            playerId: msg.playerId,
            bolt: msg.bolt,
          });
          break;
        }
        case "round_result": {
          setRoom(msg.room);
          break;
        }
        case "error": {
          setErrorToast(msg.message);
          setTimeout(() => setErrorToast(null), 2600);
          break;
        }
      }
    };

    const client = new GameClient(code, {
      onMessage: handleMessage,
      onStatusChange: (nextStatus) => {
        setStatus(nextStatus);
        if (nextStatus === "reconnecting" && !connectedRef.current && !isLocalModeRef.current) {
          clearTimeout(fallbackTimer);
          syncLocalSession(createLocalPartySession(code, initialMode));
        }
      },
      onRttChange: setRttMs,
    });
    clientRef.current = client;

    return () => {
      clearTimeout(fallbackTimer);
      client.destroy();
      clientRef.current = null;
    };
  }, [code, initialMode, syncLocalSession]);

  // Remember the party so /games can offer a one-tap rejoin
  useEffect(() => {
    try {
      localStorage.setItem(LAST_PARTY_KEY, code);
    } catch {
      // storage unavailable — rejoin shortcut is a nicety only
    }
  }, [code]);

  const mode = useMemo(
    () => getGameMode(room?.modeId ?? initialMode ?? PARTY_HUB_MODE_ID),
    [room?.modeId, initialMode]
  );
  const guideMode = mode.id === GUIDE_RUNNER_MODE_ID;
  const [anchoredPlacement, setAnchoredPlacement] = useState(false);
  const isContraptionMode = mode.id === CONTRAPTION_ARENA_MODE_ID;
  const selfPlayer = selfId && room ? room.players[selfId] : null;
  const role: PlayerRole = selfPlayer?.role ?? (isContraptionMode ? "player" : "architect");
  const phase = room?.phase ?? "lobby";
  const playerList = room ? Object.values(room.players) : [];
  const activeArenaPlayers = playerList.filter((p) => p.connected && p.role === "player");
  const readyArenaCount = activeArenaPlayers.filter((p) => p.ready).length;
  const canBuild =
    !isContraptionMode &&
    !guideMode &&
    role === "architect" &&
    (phase === "lobby" || (phase === "playing" && (room?.buildBudgetRemaining ?? 0) > 0));

  // Keyboard pilot controls for Contraption Arena
  useEffect(() => {
    if (!isContraptionMode || phase !== "playing") return;
    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") arenaInputRef.current.forward = down;
      if (k === "s" || k === "arrowdown") arenaInputRef.current.backward = down;
      if (k === "a" || k === "arrowleft") arenaInputRef.current.left = down;
      if (k === "d" || k === "arrowright") arenaInputRef.current.right = down;
      if (k === " ") {
        if (down) e.preventDefault();
        arenaInputRef.current.fire = down;
      }
    };
    const handleDown = (e: KeyboardEvent) => onKey(e, true);
    const handleUp = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener("keydown", handleDown);
    window.addEventListener("keyup", handleUp);
    return () => {
      window.removeEventListener("keydown", handleDown);
      window.removeEventListener("keyup", handleUp);
      arenaInputRef.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        fire: false,
      };
    };
  }, [isContraptionMode, phase]);

  const timeLeftSec =
    room?.phaseEndsAt != null
      ? Math.max(0, Math.ceil((room.phaseEndsAt - nowMs) / 1000))
      : null;

  const handleSetRole = useCallback(
    (nextRole: PlayerRole) => {
      if (connectedRef.current && !isLocalModeRef.current) {
        clientRef.current?.sendSetRole(nextRole);
        return;
      }
      syncLocalSession(localSetRole(ensureLocalSession(), nextRole));
    },
    [ensureLocalSession, syncLocalSession]
  );

  const handleSwapRoles = useCallback(() => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendSwapRoles();
      return;
    }
    syncLocalSession(localSwapRoles(ensureLocalSession()));
  }, [ensureLocalSession, syncLocalSession]);

  const handleSetMode = useCallback(
    (modeId: string) => {
      if (connectedRef.current && !isLocalModeRef.current) {
        clientRef.current?.sendSetMode(modeId);
        return;
      }
      syncLocalSession(localSetMode(ensureLocalSession(), modeId));
    },
    [ensureLocalSession, syncLocalSession]
  );

  const handleStartRound = useCallback(() => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendStartRound();
      return;
    }
    syncLocalSession(localStartRound(ensureLocalSession()));
  }, [ensureLocalSession, syncLocalSession]);

  const handleResetRound = useCallback(() => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendResetRound();
      return;
    }
    syncLocalSession(localResetRound(ensureLocalSession()));
  }, [ensureLocalSession, syncLocalSession]);

  const handleWorldCommand = useCallback(
    (cmd: Command) => {
      if (connectedRef.current && !isLocalModeRef.current) {
        clientRef.current?.sendWorldCommand(cmd);
        return;
      }
      const { session: next, error } = localApplyWorldCommand(
        ensureLocalSession(),
        cmd
      );
      if (error) {
        setErrorToast(error);
        setTimeout(() => setErrorToast(null), 2600);
        return;
      }
      syncLocalSession(next);
    },
    [ensureLocalSession, syncLocalSession]
  );

  const handleEntityPose = useCallback((pose: EntityPose) => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendEntityPose(pose);
    }
  }, []);

  const getArenaTime = useCallback(
    () => connectedRef.current
      ? (clientRef.current?.getServerTime() ?? Date.now())
      : Date.now(),
    []
  );

  const handleCursorPose = useCallback((cursor: CursorPose) => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendCursorPose(cursor);
    }
  }, []);

  const handleFireBolt = useCallback((bolt: BoltEvent) => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendFireBolt(bolt);
    }
  }, []);

  const handleSubmitAssembly = useCallback(
    (name: string, parts: Record<string, Part>) => {
      if (connectedRef.current && !isLocalModeRef.current) {
        clientRef.current?.sendSubmitAssembly(name, parts);
        return;
      }
      syncLocalSession(localSubmitAssembly(ensureLocalSession(), name, parts));
    },
    [ensureLocalSession, syncLocalSession]
  );

  const handleEliminated = useCallback(() => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendTriggerEvent("eliminated");
      return;
    }
    syncLocalSession(localTriggerEvent(ensureLocalSession(), "eliminated"));
  }, [ensureLocalSession, syncLocalSession]);

  const handleGoalReached = useCallback(() => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendTriggerEvent("goal_reached");
      return;
    }
    syncLocalSession(localTriggerEvent(ensureLocalSession(), "goal_reached"));
  }, [ensureLocalSession, syncLocalSession]);

  const handlePlayerFell = useCallback(() => {
    if (connectedRef.current && !isLocalModeRef.current) {
      clientRef.current?.sendTriggerEvent("player_fell");
      return;
    }
    syncLocalSession(localTriggerEvent(ensureLocalSession(), "player_fell"));
  }, [ensureLocalSession, syncLocalSession]);

  const setTouchInput = (key: keyof RunnerInputState, pressed: boolean) => {
    runnerInputRef.current[key] = pressed;
  };

  const barProps: PartyBarProps = {
    code: room?.code ?? code,
    members: playerList.filter((p) => p.connected),
    selfId,
    activeModeId: mode.id,
    connection: isLocalMode
      ? "solo"
      : status === "connected"
        ? "live"
        : "connecting",
    rttMs,
    onSwitchGame: handleSetMode,
  };
  const engine = getGameEngine(mode);

  if (engine === "hub") {
    return (
      <PartyLobby bar={barProps} onPickGame={handleSetMode} />
    );
  }

  if (engine === "sandbox") {
    return (
      <PartySandboxWorkspace
        key={`${code}:${isLocalMode}`}
        code={code}
        offline={isLocalMode}
        partyBar={<PartyBar {...barProps} />}
      />
    );
  }

  if (engine === "defense") {
    return (
      <DefenseArena code={code} leading={<PartyBar {...barProps} />} />
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-white">
      {/* Full-bleed 3D Arena or Contraption Workshop */}
      {isContraptionMode ? (
        phase === "building" ? (
          <ContraptionWorkshop
            budgetMax={room?.buildBudgetMax ?? mode.buildBudget}
            timeLeftSec={timeLeftSec}
            isReady={Boolean(selfPlayer?.ready)}
            readyCount={readyArenaCount}
            totalPlayers={Math.max(1, activeArenaPlayers.length)}
            onSubmit={handleSubmitAssembly}
          />
        ) : (
          <ContraptionArenaCanvas
            scene={scene}
            phase={phase}
            selfId={selfId}
            players={room?.players ?? {}}
            eliminatedIds={room?.eliminatedIds ?? []}
            remotePosesRef={remotePosesRef}
            remoteBoltsRef={remoteBoltsRef}
            inputRef={arenaInputRef}
            onLocalPose={handleEntityPose}
            onFireBolt={handleFireBolt}
            onEliminated={handleEliminated}
            onHudUpdate={setArenaHud}
          />
        )
      ) : (
        <PlayArenaCanvas
          scene={scene}
          mode={mode}
          phase={phase}
          role={role}
          selfId={selfId}
          players={room?.players ?? {}}
          remotePosesRef={remotePosesRef}
          remoteCursorsRef={remoteCursorsRef}
          runnerInputRef={runnerInputRef}
          activeColor={activeColor}
          canBuild={canBuild}
          anchoredPlacement={anchoredPlacement}
          getArenaTime={getArenaTime}
          onWorldCommand={handleWorldCommand}
          onEntityPose={handleEntityPose}
          onCursorPose={handleCursorPose}
          onGoalReached={handleGoalReached}
          onPlayerFell={handlePlayerFell}
        />
      )}

      {/* Top HUD: party bar (group + game switcher), phase/timer, role switcher */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-2 p-3 sm:p-4">
        <div className="pointer-events-none flex flex-col items-start gap-2">
          <div className="pointer-events-auto">
            <PartyBar {...barProps} />
          </div>

          {/* Role Switcher Pill (only for asymmetric Architect/Runner modes) */}
          {!isContraptionMode && (
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/85 p-1 backdrop-blur-md">
              <button
                type="button"
                onClick={() => handleSetRole("architect")}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  role === "architect"
                    ? "bg-sky-500 text-slate-950"
                    : "text-slate-300 hover:bg-white/10"
                }`}
              >
                <Hammer className="h-3.5 w-3.5" />
                {guideMode ? "Guide" : "Architect"}
              </button>
              <button
                type="button"
                onClick={() => handleSetRole("runner")}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  role === "runner"
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-300 hover:bg-white/10"
                }`}
              >
                <PersonStanding className="h-3.5 w-3.5" />
                Runner
              </button>
              <button
                type="button"
                onClick={handleSwapRoles}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                title="Swap everyone's roles"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Phase / Timer */}
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-slate-900/85 px-3.5 py-1.5 backdrop-blur-md">
          {phase === "lobby" && (
            <>
              <button
                type="button"
                onClick={handleStartRound}
                className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Start round
              </button>
            </>
          )}
          {phase === "building" && (
            <span className="text-xs font-black text-amber-300">
              Workshop · {timeLeftSec ?? 0}s ({readyArenaCount}/
              {Math.max(1, activeArenaPlayers.length)} ready)
            </span>
          )}
          {phase === "countdown" && (
            <span className="text-sm font-black text-amber-400">
              Starting in {timeLeftSec ?? 3}...
            </span>
          )}
          {phase === "playing" && (
            <>
              <span className="font-mono text-base font-black text-amber-400">
                {timeLeftSec ?? 0}s
              </span>
              <button
                type="button"
                onClick={handleResetRound}
                className="ml-1 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                title="Reset to Lobby"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {phase === "round_end" && (
            <span className="text-xs font-bold text-emerald-400">
              Round complete
            </span>
          )}
        </div>
      </div>

      {/* Contraption Arena Live Battle HUD */}
      {isContraptionMode && phase === "playing" && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex flex-col items-center gap-2 px-4">
          <div className="pointer-events-auto flex items-center gap-4 rounded-2xl border border-white/15 bg-slate-900/90 px-4 py-2.5 text-xs backdrop-blur-md shadow-2xl">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-400">HULL</span>
              <div className="h-2.5 w-28 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (arenaHud.hp / Math.max(1, arenaHud.maxHp)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <span className="font-mono font-bold text-white">
                {arenaHud.hp}
              </span>
            </div>
            {arenaHud.botHp !== null && (
              <div className="flex items-center gap-1.5 border-l border-white/10 pl-3 text-rose-300">
                <span className="font-bold">DRONE</span>
                <span className="font-mono font-black">
                  {arenaHud.botHp > 0 ? `${arenaHud.botHp} HP` : "DESTROYED!"}
                </span>
              </div>
            )}
            <span className="hidden border-l border-white/10 pl-3 text-slate-300 sm:inline">
              <strong className="text-white">WASD / Arrows</strong> fly ·{" "}
              <strong className="text-white">Space</strong> fire · Knock rivals off the ring!
            </span>
          </div>
        </div>
      )}

      {/* Error Toast */}
      {errorToast && (
        <div className="fixed left-1/2 top-20 z-30 -translate-x-1/2 rounded-xl border border-rose-500/40 bg-rose-950/90 px-4 py-2 text-xs font-semibold text-rose-200 shadow-lg backdrop-blur-md">
          {errorToast}
        </div>
      )}

      {/* Architect Bottom Dock (Colors + Live Block Budget) */}
      {role === "architect" && guideMode && (
        <p className="pointer-events-none fixed bottom-4 left-1/2 z-20 w-max max-w-[90vw] -translate-x-1/2 rounded-xl bg-slate-900/95 px-4 py-2 text-center text-sm text-white">
          Tap a landing to mark it. Tap a purple gate to open it.
        </p>
      )}
      {role === "architect" && !guideMode && (
        <div className="pointer-events-auto fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-white/15 bg-slate-900/90 px-4 py-2.5 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-1.5">
            {ARCHITECT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setActiveColor(hex)}
                className={`h-6 w-6 rounded-full border-2 transition ${
                  activeColor === hex
                    ? "scale-110 border-white"
                    : "border-transparent opacity-80 hover:opacity-100"
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <Button
            aria-label="Anchored placement"
            aria-pressed={anchoredPlacement}
            onClick={() => setAnchoredPlacement((anchored) => !anchored)}
            className="rounded-lg bg-slate-800 px-2 py-1 text-xs font-semibold text-white"
          >
            {anchoredPlacement ? "Anchored" : "Drop cube"}
          </Button>
          <div className="h-5 w-px bg-white/15" />
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-400">Blocks</span>
            <span className="font-mono font-bold text-sky-400">
              {room?.buildBudgetRemaining ?? mode.buildBudget}/
              {room?.buildBudgetMax ?? mode.buildBudget}
            </span>
          </div>
          <div className="hidden text-[11px] text-slate-400 sm:block">
            Tap: {anchoredPlacement ? "Place" : "Drop"} · Right-click: Carve · Drag: Orbit
          </div>
        </div>
      )}

      {/* Runner Bottom Controls (Keyboard hint + Touch Controls) */}
      {role === "runner" && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex items-end justify-between px-4">
          {/* Mobile Touch D-Pad */}
          <div className="pointer-events-auto grid grid-cols-3 gap-1.5 sm:hidden">
            <div />
            <button
              type="button"
              onPointerDown={() => setTouchInput("forward", true)}
              onPointerUp={() => setTouchInput("forward", false)}
              onPointerLeave={() => setTouchInput("forward", false)}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900/85 font-bold text-white ring-1 ring-white/20 active:bg-sky-500"
            >
              ↑
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() => setTouchInput("left", true)}
              onPointerUp={() => setTouchInput("left", false)}
              onPointerLeave={() => setTouchInput("left", false)}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900/85 font-bold text-white ring-1 ring-white/20 active:bg-sky-500"
            >
              ←
            </button>
            <button
              type="button"
              onPointerDown={() => setTouchInput("backward", true)}
              onPointerUp={() => setTouchInput("backward", false)}
              onPointerLeave={() => setTouchInput("backward", false)}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900/85 font-bold text-white ring-1 ring-white/20 active:bg-sky-500"
            >
              ↓
            </button>
            <button
              type="button"
              onPointerDown={() => setTouchInput("right", true)}
              onPointerUp={() => setTouchInput("right", false)}
              onPointerLeave={() => setTouchInput("right", false)}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900/85 font-bold text-white ring-1 ring-white/20 active:bg-sky-500"
            >
              →
            </button>
          </div>

          <div className="pointer-events-auto mx-auto hidden rounded-xl border border-white/15 bg-slate-900/85 px-4 py-2 text-xs text-slate-300 backdrop-blur-md sm:block">
            <span className="font-bold text-white">WASD / Arrows</span> to run ·{" "}
            <span className="font-bold text-white">Space</span> to jump · Reach
            the <span className="font-bold text-amber-400">Gold Beacon</span>!
          </div>

          <button
            type="button"
            onPointerDown={() => setTouchInput("jump", true)}
            onPointerUp={() => setTouchInput("jump", false)}
            onPointerLeave={() => setTouchInput("jump", false)}
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 font-black text-slate-950 shadow-lg active:scale-95 sm:hidden"
          >
            JUMP
          </button>
        </div>
      )}

      {/* Round Result Modal */}
      {phase === "round_end" && room?.lastResult && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-slate-900 p-6 text-center shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Round {room.roundNumber} Result
            </div>
            <h2 className="mt-2 text-xl font-black text-white">
              {room.lastResult.reason}
            </h2>

            <div className="mt-4 space-y-1.5 rounded-xl bg-slate-950/70 p-3 text-left text-xs">
              {playerList.map((p) => (
                <div key={p.id} className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: p.color }}
                    />
                    {p.name}
                    <span className="text-[10px] uppercase text-slate-400">
                      ({p.role})
                    </span>
                  </span>
                  <span className="font-mono font-bold text-amber-400">
                    {p.score} pts
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleSwapRoles}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Swap roles
              </button>
              <button
                type="button"
                onClick={handleStartRound}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
