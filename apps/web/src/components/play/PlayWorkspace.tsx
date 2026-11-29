import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Hammer,
  PersonStanding,
  Play,
  RefreshCw,
  RotateCcw,
  Users,
  Wifi,
} from "lucide-react";
import {
  applyCommand,
  BUILTIN_GAME_MODES,
  DEFAULT_GAME_MODE_ID,
  getGameMode,
  type Command,
  type CursorPose,
  type EntityPose,
  type PlayerRole,
  type RoomState,
  type SceneState,
  type ServerMessage,
} from "@blocks/core";
import { GameClient, type ConnectionStatus } from "@/lib/gameClient";
import type { RunnerInputState } from "./PlayArenaCanvas";

const PlayArenaCanvas = dynamic(() => import("./PlayArenaCanvas"), {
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

export default function PlayWorkspace({ code }: { code: string }) {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [scene, setScene] = useState<SceneState>(() =>
    getGameMode(DEFAULT_GAME_MODE_ID).createInitialScene()
  );
  const [activeColor, setActiveColor] = useState<string>(ARCHITECT_COLORS[0]!);
  const [copied, setCopied] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const clientRef = useRef<GameClient | null>(null);
  const remotePosesRef = useRef<Map<string, EntityPose>>(new Map());
  const remoteCursorsRef = useRef<Map<string, CursorPose>>(new Map());
  const runnerInputRef = useRef<RunnerInputState>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
  });

  // 250ms UI clock for smooth countdown/round timer display
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const handleMessage = (msg: ServerMessage) => {
      switch (msg.type) {
        case "welcome": {
          setSelfId(msg.playerId);
          setRoom(msg.room);
          setScene(msg.scene);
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
            applyCommand(next, msg.command);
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
      onStatusChange: setStatus,
      onRttChange: setRttMs,
    });
    clientRef.current = client;

    return () => {
      client.destroy();
      clientRef.current = null;
    };
  }, [code]);

  const mode = useMemo(
    () => getGameMode(room?.modeId ?? DEFAULT_GAME_MODE_ID),
    [room?.modeId]
  );
  const selfPlayer = selfId && room ? room.players[selfId] : null;
  const role: PlayerRole = selfPlayer?.role ?? "architect";
  const phase = room?.phase ?? "lobby";
  const playerList = room ? Object.values(room.players) : [];
  const canBuild =
    role === "architect" &&
    (phase === "lobby" || (phase === "playing" && (room?.buildBudgetRemaining ?? 0) > 0));

  const timeLeftSec =
    room?.phaseEndsAt != null
      ? Math.max(0, Math.ceil((room.phaseEndsAt - nowMs) / 1000))
      : null;

  const handleCopyLink = () => {
    if (typeof window === "undefined") return;
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleWorldCommand = useCallback((cmd: Command) => {
    clientRef.current?.sendWorldCommand(cmd);
  }, []);

  const handleEntityPose = useCallback((pose: EntityPose) => {
    clientRef.current?.sendEntityPose(pose);
  }, []);

  const handleCursorPose = useCallback((cursor: CursorPose) => {
    clientRef.current?.sendCursorPose(cursor);
  }, []);

  const handleGoalReached = useCallback(() => {
    clientRef.current?.sendTriggerEvent("goal_reached");
  }, []);

  const handlePlayerFell = useCallback(() => {
    clientRef.current?.sendTriggerEvent("player_fell");
  }, []);

  const setTouchInput = (key: keyof RunnerInputState, pressed: boolean) => {
    runnerInputRef.current[key] = pressed;
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-white">
      {/* Full-bleed 3D Arena */}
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
        onWorldCommand={handleWorldCommand}
        onEntityPose={handleEntityPose}
        onCursorPose={handleCursorPose}
        onGoalReached={handleGoalReached}
        onPlayerFell={handlePlayerFell}
      />

      {/* Top HUD Bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4">
        {/* Left: Back + Room Code + Share */}
        <div className="pointer-events-auto flex items-center gap-2">
          <Link
            href="/play"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-slate-900/80 text-slate-200 backdrop-blur-md transition hover:bg-slate-800"
            title="Back to Party Lobby"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>

          <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-900/85 px-3 py-1.5 backdrop-blur-md">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Room
            </span>
            <span className="font-mono text-sm font-black tracking-widest text-sky-400">
              {room?.code ?? code}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className="ml-1 rounded-md p-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
              title="Copy Invite Link"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
            <a
              href={`/play/${room?.code ?? code}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-md p-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
              title="Open 2nd Tab to test multiplayer solo"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Mode Toggle */}
          <div className="hidden items-center rounded-xl border border-white/15 bg-slate-900/85 p-0.5 backdrop-blur-md md:flex">
            {BUILTIN_GAME_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => clientRef.current?.sendSetMode(m.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  mode.id === m.id
                    ? "bg-sky-500 text-slate-950"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                {m.name}
              </button>
            ))}
          </div>
        </div>

        {/* Center: Phase / Timer */}
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-slate-900/85 px-3.5 py-1.5 backdrop-blur-md">
          {phase === "lobby" && (
            <>
              <span className="text-xs font-semibold text-slate-300">
                {mode.name}
              </span>
              <button
                type="button"
                onClick={() => clientRef.current?.sendStartRound()}
                className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Start Round
              </button>
            </>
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
                onClick={() => clientRef.current?.sendResetRound()}
                className="ml-1 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                title="Reset to Lobby"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {phase === "round_end" && (
            <span className="text-xs font-bold text-emerald-400">
              Round Complete
            </span>
          )}
        </div>

        {/* Right: Players + Live RTT Telemetry */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/85 px-2.5 py-1.5 text-xs backdrop-blur-md">
            <Users className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-bold">{playerList.length}</span>
          </div>

          <div
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/85 px-2.5 py-1.5 font-mono text-xs backdrop-blur-md"
            title="Live WebSocket round-trip latency to Cloudflare Edge"
          >
            <Wifi
              className={`h-3.5 w-3.5 ${
                status === "connected"
                  ? "text-emerald-400"
                  : status === "reconnecting"
                    ? "text-amber-400"
                    : "text-rose-400"
              }`}
            />
            <span>
              {status === "connected"
                ? rttMs !== null
                  ? `${rttMs}ms`
                  : "Live"
                : status}
            </span>
          </div>
        </div>
      </div>

      {/* Role Switcher Pill (Top-Left below header) */}
      <div className="pointer-events-auto fixed left-3 top-16 z-20 flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/85 p-1 backdrop-blur-md sm:left-4">
        <button
          type="button"
          onClick={() => clientRef.current?.sendSetRole("architect")}
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
            role === "architect"
              ? "bg-sky-500 text-slate-950"
              : "text-slate-300 hover:bg-white/10"
          }`}
        >
          <Hammer className="h-3.5 w-3.5" />
          Architect
        </button>
        <button
          type="button"
          onClick={() => clientRef.current?.sendSetRole("runner")}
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
          onClick={() => clientRef.current?.sendSwapRoles()}
          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          title="Swap everyone's roles"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Error Toast */}
      {errorToast && (
        <div className="fixed left-1/2 top-20 z-30 -translate-x-1/2 rounded-xl border border-rose-500/40 bg-rose-950/90 px-4 py-2 text-xs font-semibold text-rose-200 shadow-lg backdrop-blur-md">
          {errorToast}
        </div>
      )}

      {/* Architect Bottom Dock (Colors + Live Block Budget) */}
      {role === "architect" && (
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
          <div className="h-5 w-px bg-white/15" />
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-400">Blocks</span>
            <span className="font-mono font-bold text-sky-400">
              {room?.buildBudgetRemaining ?? mode.buildBudget}/
              {room?.buildBudgetMax ?? mode.buildBudget}
            </span>
          </div>
          <div className="hidden text-[11px] text-slate-400 sm:block">
            Click: Place · Right-Click: Carve · Drag: Orbit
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
                onClick={() => clientRef.current?.sendSwapRoles()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Swap Roles
              </button>
              <button
                type="button"
                onClick={() => clientRef.current?.sendStartRound()}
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
