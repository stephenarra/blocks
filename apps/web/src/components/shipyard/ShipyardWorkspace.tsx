import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  AlertTriangle,
  ArrowLeft,
  Compass,
  Crosshair,
  Flame,
  FlipHorizontal2,
  Heart,
  Loader2,
  Rocket,
  RotateCw,
  Share2,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Undo2,
  Wrench,
  Zap,
} from "lucide-react";
import {
  analyzeShip,
  CONTRAPTION_ARENA_MODE_ID,
  coordKey,
  createDefaultSceneState,
  createShipSceneFromBlueprint,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  generateRoomCode,
  getPartDefinition,
  rotateQuarterTurn,
  SHIP_BLUEPRINTS,
  type Part,
  type QuarterTurn,
  type ShipBlueprintId,
  type ShipPartKind,
  type SocketPlacementResult,
} from "@blocks/core";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";
import { PENDING_ARENA_SHIP_KEY } from "@/components/viewer/PlayablePostcard";
import {
  ShipyardCanvas,
  type FlightHudSnapshot,
} from "@/components/shipyard/ShipyardCanvas";
import {
  EMPTY_FLIGHT_INPUT,
  type FlightInput,
} from "@/simulation/shipFlight";
import {
  playEraseSound,
  playLaunchSound,
  playRotateSound,
  playSnapSound,
  playUndoSound,
} from "@/lib/sound";

const BUILDABLE_SHIP_PARTS: ReadonlyArray<{
  kind: ShipPartKind;
  label: string;
  shortcut: string;
  accent: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { kind: "hull", label: "Hull", shortcut: "1", accent: "#CBD5E1", icon: Wrench },
  { kind: "wing", label: "Wing", shortcut: "2", accent: "#F97316", icon: Sparkles },
  { kind: "thruster", label: "Thruster", shortcut: "3", accent: "#EF4444", icon: Flame },
  { kind: "gyro", label: "Gyro", shortcut: "4", accent: "#A855F7", icon: Compass },
  { kind: "blaster", label: "Blaster", shortcut: "5", accent: "#FACC15", icon: Crosshair },
  { kind: "shield", label: "Shield", shortcut: "6", accent: "#22D3EE", icon: Shield },
];

const INITIAL_FLIGHT_HUD: FlightHudSnapshot = {
  status: "flying",
  distance: 0,
  score: 0,
  asteroidsDestroyed: 0,
  coreHp: 4,
  maxCoreHp: 4,
  partsAlive: 1,
  partsLost: 0,
  speed: 0,
  thrustImbalance: 0,
  hasBlasters: false,
};

export const ShipyardWorkspace: React.FC = () => {
  const router = useRouter();
  const { data: session } = useSession();
  const [phase, setPhase] = useState<"build" | "flight">("build");
  const [parts, setParts] = useState<Record<string, Part>>(
    () => createShipSceneFromBlueprint("dart").parts
  );
  const [history, setHistory] = useState<Array<Record<string, Part>>>([]);
  const [activeBlueprint, setActiveBlueprint] =
    useState<ShipBlueprintId | null>("dart");

  const savePostcardMutation = api.model.create.useMutation({
    onSuccess: (created) => {
      void router.push(`/m/${created.id}`);
    },
  });

  const handleSavePostcard = useCallback(() => {
    if (!session?.user) {
      void signInApp({ callbackUrl: "/shipyard" });
      return;
    }
    const base = createDefaultSceneState();
    base.parts = parts;
    const bpLabel =
      (activeBlueprint
        ? SHIP_BLUEPRINTS.find((b) => b.id === activeBlueprint)?.label
        : null) ?? "Custom Ship";
    savePostcardMutation.mutate({
      name: `${bpLabel} Ship`,
      data: encodeSceneState(base),
      published: true,
    });
  }, [session?.user, parts, activeBlueprint, savePostcardMutation]);

  const handleLaunchPartyBattle = useCallback(() => {
    const bpLabel =
      (activeBlueprint
        ? SHIP_BLUEPRINTS.find((b) => b.id === activeBlueprint)?.label
        : null) ?? "Custom Ship";
    try {
      sessionStorage.setItem(
        PENDING_ARENA_SHIP_KEY,
        JSON.stringify({ name: bpLabel, parts })
      );
    } catch {
      // ignore storage errors
    }
    const code = generateRoomCode();
    void router.push(`/play/${code}?mode=${CONTRAPTION_ARENA_MODE_ID}`);
  }, [activeBlueprint, parts, router]);

  const [activePartKind, setActivePartKind] = useState<ShipPartKind>("thruster");
  const [removeMode, setRemoveMode] = useState(false);
  const [mirrorX, setMirrorX] = useState(true);
  const [manualRotation, setManualRotation] = useState<QuarterTurn | null>(null);
  const [hoverPlacement, setHoverPlacement] =
    useState<SocketPlacementResult | null>(null);

  const [flightRunId, setFlightRunId] = useState(1);
  const [flightHud, setFlightHud] =
    useState<FlightHudSnapshot>(INITIAL_FLIGHT_HUD);
  const touchInputRef = useRef<FlightInput>({ ...EMPTY_FLIGHT_INPUT });
  const nextIdRef = useRef(100);

  const diagnostics = useMemo(() => analyzeShip(parts), [parts]);

  const pushHistory = useCallback((snapshot: Record<string, Part>) => {
    setHistory((prev) => [...prev.slice(-24), snapshot]);
  }, []);

  const handleLoadBlueprint = useCallback(
    (id: ShipBlueprintId) => {
      pushHistory(parts);
      setParts(createShipSceneFromBlueprint(id).parts);
      setActiveBlueprint(id);
      setManualRotation(null);
      setRemoveMode(false);
      playSnapSound();
    },
    [parts, pushHistory]
  );

  const handlePlaceAtSocket = useCallback(
    (placement: SocketPlacementResult) => {
      const def = getPartDefinition(activePartKind);
      const color = def.ship?.defaultColor ?? "#CBD5E1";
      const material = def.ship?.defaultMaterial ?? "matte";

      pushHistory(parts);
      setActiveBlueprint(null);

      setParts((prev) => {
        const next = { ...prev };
        const id = `part_${nextIdRef.current++}`;
        next[id] = {
          position: [...placement.position],
          rotation: [...placement.rotation],
          kind: activePartKind,
          color,
          layer: DEFAULT_LAYER_ID,
          material,
        };

        if (placement.mirrorPosition && placement.mirrorRotation) {
          const mirrorId = `part_${nextIdRef.current++}`;
          next[mirrorId] = {
            position: [...placement.mirrorPosition],
            rotation: [...placement.mirrorRotation],
            kind: activePartKind,
            color,
            layer: DEFAULT_LAYER_ID,
            material,
          };
        }
        return next;
      });

      playSnapSound();
    },
    [activePartKind, parts, pushHistory]
  );

  const handleRemovePart = useCallback(
    (partId: string) => {
      const target = parts[partId];
      if (!target || getPartDefinition(target.kind).ship?.isCore) return;

      pushHistory(parts);
      setActiveBlueprint(null);

      setParts((prev) => {
        const next = { ...prev };
        delete next[partId];

        if (mirrorX && target.position[0] !== 0) {
          const mirrorKey = coordKey([
            -target.position[0],
            target.position[1],
            target.position[2],
          ]);
          for (const [id, p] of Object.entries(next)) {
            if (
              coordKey(p.position) === mirrorKey &&
              !getPartDefinition(p.kind).ship?.isCore
            ) {
              delete next[id];
              break;
            }
          }
        }
        return next;
      });

      playEraseSound();
    },
    [mirrorX, parts, pushHistory]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setParts(last);
      playUndoSound();
      return prev.slice(0, -1);
    });
  }, []);

  const handleLaunch = useCallback(() => {
    if (!diagnostics.hasCore) return;
    touchInputRef.current = { ...EMPTY_FLIGHT_INPUT };
    setFlightRunId((r) => r + 1);
    setFlightHud({
      ...INITIAL_FLIGHT_HUD,
      partsAlive: diagnostics.attachedIds.length,
    });
    setPhase("flight");
    playLaunchSound();
  }, [diagnostics.attachedIds.length, diagnostics.hasCore]);

  const handleReturnToBuild = useCallback(() => {
    touchInputRef.current = { ...EMPTY_FLIGHT_INPUT };
    setPhase("build");
  }, []);

  // Keyboard shortcuts for crisp, snappy Shipyard ergonomics
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (phase === "flight") {
        if (e.code === "Escape") {
          handleReturnToBuild();
        }
        return;
      }

      // Build shortcuts
      if (e.key >= "1" && e.key <= "6") {
        const item = BUILDABLE_SHIP_PARTS[Number(e.key) - 1];
        if (item) {
          setActivePartKind(item.kind);
          setRemoveMode(false);
          setManualRotation(null);
        }
      } else if (e.key === "r" || e.key === "R") {
        setManualRotation((prev) => rotateQuarterTurn(prev ?? [0, 0, 0], "y", 1));
        playRotateSound();
      } else if (e.key === "m" || e.key === "M") {
        setMirrorX((v) => !v);
      } else if (e.key === "x" || e.key === "X" || e.key === "Backspace") {
        setRemoveMode((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      } else if (e.code === "Space") {
        e.preventDefault();
        handleLaunch();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, handleLaunch, handleReturnToBuild, handleUndo]);

  const activeDef = getPartDefinition(activePartKind);

  // Clamp thrust imbalance onto [-1, 1] for the visual Balance Gauge
  const balanceOffsetPct =
    50 + Math.max(-44, Math.min(44, -diagnostics.thrustImbalance * 14));
  const isBalanced = Math.abs(diagnostics.thrustImbalance) <= 0.65;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#060913] text-slate-100">
      {/* Full-Bleed 3D Space Dock / Flight Canvas */}
      <ShipyardCanvas
        phase={phase}
        parts={parts}
        diagnostics={diagnostics}
        activePartKind={activePartKind}
        removeMode={removeMode}
        mirrorX={mirrorX}
        manualRotation={manualRotation}
        flightRunId={flightRunId}
        touchInputRef={touchInputRef}
        onPlaceAtSocket={handlePlaceAtSocket}
        onRemovePart={handleRemovePart}
        onHoverPlacementChange={setHoverPlacement}
        onFlightHudUpdate={setFlightHud}
      />

      {/* ── Top Floating Bar ─────────────────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4">
        {/* Left: Back + Title + Blueprints */}
        <div className="pointer-events-auto flex items-center gap-2">
          <Link
            href="/"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/70 bg-slate-900/80 text-slate-300 backdrop-blur-md transition hover:border-sky-400/60 hover:text-white"
            title="Back to Home"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>

          <div className="flex items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/80 px-3 py-2 backdrop-blur-md">
            <Rocket className="h-4 w-4 text-sky-400" />
            <span className="text-sm font-bold tracking-wide text-white">
              SHIPYARD
            </span>
          </div>

          {phase === "build" && (
            <div className="hidden items-center gap-1 rounded-xl border border-slate-700/70 bg-slate-900/80 p-1 backdrop-blur-md md:flex">
              {SHIP_BLUEPRINTS.map((bp) => (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => handleLoadBlueprint(bp.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    activeBlueprint === bp.id
                      ? "bg-sky-500/25 text-sky-300"
                      : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  }`}
                  title={bp.tagline}
                >
                  {bp.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Center: Flight Telemetry Strip */}
        {phase === "flight" && (
          <div className="pointer-events-auto flex items-center gap-4 rounded-2xl border border-slate-700/80 bg-slate-950/85 px-4 py-2 backdrop-blur-md">
            <div className="text-center">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Distance
              </div>
              <div className="font-mono text-base font-bold text-sky-300">
                {flightHud.distance}m
              </div>
            </div>
            <div className="h-6 w-px bg-slate-800" />
            <div className="text-center">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Score
              </div>
              <div className="font-mono text-base font-bold text-amber-300">
                {flightHud.score}
              </div>
            </div>
            <div className="h-6 w-px bg-slate-800" />
            <div className="flex items-center gap-1.5">
              <Heart className="h-4 w-4 text-rose-400" />
              <div className="flex gap-1">
                {Array.from({ length: flightHud.maxCoreHp }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-2.5 w-3.5 rounded-sm transition ${
                      i < flightHud.coreHp ? "bg-rose-500" : "bg-slate-800"
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="hidden h-6 w-px bg-slate-800 sm:block" />
            <div className="hidden text-center sm:block">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Modules
              </div>
              <div className="font-mono text-sm font-bold text-emerald-300">
                {flightHud.partsAlive}
                {flightHud.partsLost > 0 && (
                  <span className="ml-1 text-rose-400">
                    (-{flightHud.partsLost})
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Right: Mirror, Undo, LAUNCH / TWEAK */}
        <div className="pointer-events-auto flex items-center gap-2">
          {phase === "build" ? (
            <>
              <button
                type="button"
                onClick={() => setMirrorX((v) => !v)}
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold backdrop-blur-md transition ${
                  mirrorX
                    ? "border-sky-400/70 bg-sky-500/20 text-sky-200"
                    : "border-slate-700/70 bg-slate-900/80 text-slate-400 hover:text-white"
                }`}
                title="Mirror Left & Right (M)"
              >
                <FlipHorizontal2 className="h-4 w-4" />
                <span className="hidden sm:inline">Mirror</span>
              </button>

              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length === 0}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/70 bg-slate-900/80 text-slate-300 backdrop-blur-md transition hover:border-slate-500 hover:text-white disabled:opacity-40"
                title="Undo (Cmd/Ctrl+Z)"
              >
                <Undo2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleSavePostcard}
                disabled={!diagnostics.hasCore || savePostcardMutation.isLoading}
                className="flex h-10 items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-200 backdrop-blur-md transition hover:bg-emerald-500/25 disabled:opacity-40"
                title="Save & Share as Playable 3D Postcard"
              >
                {savePostcardMutation.isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
                <span className="hidden md:inline">Postcard</span>
              </button>

              <button
                type="button"
                onClick={handleLaunchPartyBattle}
                disabled={!diagnostics.hasCore}
                className="flex h-10 items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 text-xs font-bold text-amber-200 backdrop-blur-md transition hover:bg-amber-500/25 disabled:opacity-40"
                title="Take this ship into a multiplayer Build & Battle Arena"
              >
                <Swords className="h-4 w-4" />
                <span className="hidden md:inline">Battle</span>
              </button>

              <button
                type="button"
                onClick={handleLaunch}
                disabled={!diagnostics.hasCore}
                className="flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-bold text-white shadow-lg shadow-sky-500/25 transition hover:from-sky-400 hover:to-indigo-400 active:scale-95 disabled:opacity-40"
              >
                <Rocket className="h-4 w-4" />
                <span>LAUNCH</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReturnToBuild}
              className="flex h-10 items-center gap-2 rounded-xl border border-sky-400/60 bg-slate-900/90 px-4 text-sm font-bold text-sky-200 backdrop-blur-md transition hover:bg-slate-800"
            >
              <Wrench className="h-4 w-4" />
              <span>TWEAK SHIP</span>
            </button>
          )}
        </div>
      </div>

      {/* ── Build Phase: Left Compact Diagnostics Card ───────────────────────── */}
      {phase === "build" && (
        <div className="pointer-events-none absolute left-3 top-16 z-20 hidden w-60 flex-col gap-2 sm:left-4 sm:flex">
          <div className="pointer-events-auto rounded-2xl border border-slate-800/90 bg-slate-950/80 p-3.5 backdrop-blur-md">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Ship Specs
              </span>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                {diagnostics.partCount} parts
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <StatRow
                label="Thrust"
                value={diagnostics.totalThrust}
                max={48}
                color="bg-rose-500"
              />
              <StatRow
                label="Agility"
                value={diagnostics.totalTurnTorque}
                max={32}
                color="bg-purple-500"
              />
              <StatRow
                label="Firepower"
                value={diagnostics.totalFirepower * 10}
                max={40}
                display={`${diagnostics.totalFirepower}`}
                color="bg-amber-400"
              />
              <StatRow
                label="Hull HP"
                value={diagnostics.totalHp}
                max={36}
                color="bg-cyan-400"
              />
            </div>

            {/* Balance Gauge */}
            <div className="mt-3 border-t border-slate-800/80 pt-2.5">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Thrust Balance</span>
                <span
                  className={
                    isBalanced
                      ? "font-semibold text-emerald-400"
                      : "font-semibold text-amber-400"
                  }
                >
                  {isBalanced ? "Straight" : "Pulls!"}
                </span>
              </div>
              <div className="relative h-2 w-full rounded-full bg-slate-800">
                <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-slate-600" />
                <div
                  className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-950 transition-all ${
                    isBalanced ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                  style={{ left: `${balanceOffsetPct}%` }}
                />
              </div>
            </div>

            {/* Live Warnings */}
            {diagnostics.warnings.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5">
                {diagnostics.warnings.slice(0, 2).map((w) => (
                  <div
                    key={w.code}
                    className="flex items-start gap-1.5 rounded-lg bg-amber-500/15 px-2 py-1.5 text-[11px] text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{w.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Build Phase: Bottom Tactile Part Dock ────────────────────────────── */}
      {phase === "build" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 p-3 sm:p-4">
          {/* Live Socket Hover Feedback Pill */}
          {hoverPlacement && hoverPlacement.warnings.length > 0 ? (
            <div className="flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-950/90 px-3 py-1 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              <span>{hoverPlacement.warnings[0]}</span>
            </div>
          ) : (
            <div className="rounded-full border border-slate-800/80 bg-slate-950/75 px-3 py-1 text-[11px] text-slate-400 backdrop-blur-md">
              {removeMode
                ? "Click any module to pop it off (Right-click works anytime)"
                : `${activeDef.label}: ${activeDef.ship?.hint ?? "Click any glowing socket to snap"}`}
            </div>
          )}

          {/* 6-Part Dock + Rotate + Remove */}
          <div className="pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-700/80 bg-slate-950/90 p-1.5 shadow-2xl backdrop-blur-xl">
            {BUILDABLE_SHIP_PARTS.map((item) => {
              const Icon = item.icon;
              const selected = !removeMode && activePartKind === item.kind;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => {
                    setActivePartKind(item.kind);
                    setRemoveMode(false);
                    setManualRotation(null);
                  }}
                  className={`relative flex min-w-[62px] flex-col items-center gap-1 rounded-xl px-2.5 py-2 transition ${
                    selected
                      ? "bg-sky-500/25 text-white ring-1 ring-sky-400"
                      : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-200"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: item.accent }}
                  />
                  <Icon className="h-4 w-4" />
                  <span className="text-[11px] font-semibold">{item.label}</span>
                  <span className="absolute right-1 top-1 hidden font-mono text-[9px] text-slate-500 sm:block">
                    {item.shortcut}
                  </span>
                </button>
              );
            })}

            <div className="mx-0.5 h-10 w-px bg-slate-800" />

            <button
              type="button"
              onClick={() => {
                setManualRotation((prev) =>
                  rotateQuarterTurn(prev ?? [0, 0, 0], "y", 1)
                );
                playRotateSound();
              }}
              className="flex min-w-[54px] flex-col items-center gap-1 rounded-xl px-2.5 py-2 text-slate-300 transition hover:bg-slate-800/80 hover:text-white"
              title="Rotate Part (R)"
            >
              <RotateCw className="h-4 w-4" />
              <span className="text-[11px] font-semibold">Rotate</span>
            </button>

            <button
              type="button"
              onClick={() => setRemoveMode((v) => !v)}
              className={`flex min-w-[54px] flex-col items-center gap-1 rounded-xl px-2.5 py-2 transition ${
                removeMode
                  ? "bg-rose-500/25 text-rose-200 ring-1 ring-rose-400"
                  : "text-slate-400 hover:bg-slate-800/80 hover:text-rose-300"
              }`}
              title="Remove Mode (X)"
            >
              <Trash2 className="h-4 w-4" />
              <span className="text-[11px] font-semibold">Pop</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Flight Phase: Touch Controls & Hints ─────────────────────────────── */}
      {phase === "flight" && flightHud.status === "flying" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between p-4 sm:p-6">
          {/* Left Touch Steer Pad */}
          <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
            <button
              type="button"
              onPointerDown={() => {
                touchInputRef.current.steer = -1;
              }}
              onPointerUp={() => {
                touchInputRef.current.steer = 0;
              }}
              onPointerLeave={() => {
                touchInputRef.current.steer = 0;
              }}
              className="flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900/80 text-xl font-bold text-white active:bg-sky-500/40"
            >
              ◀
            </button>
            <button
              type="button"
              onPointerDown={() => {
                touchInputRef.current.steer = 1;
              }}
              onPointerUp={() => {
                touchInputRef.current.steer = 0;
              }}
              onPointerLeave={() => {
                touchInputRef.current.steer = 0;
              }}
              className="flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900/80 text-xl font-bold text-white active:bg-sky-500/40"
            >
              ▶
            </button>
          </div>

          {/* Desktop Controls Hint */}
          <div className="mx-auto hidden rounded-full border border-slate-800/80 bg-slate-950/75 px-4 py-1.5 text-xs text-slate-300 backdrop-blur-md sm:flex sm:items-center sm:gap-3">
            <span>
              <strong className="text-white">A / D</strong> Steer
            </span>
            <span className="text-slate-600">·</span>
            <span>
              <strong className="text-white">W</strong> Boost
            </span>
            <span className="text-slate-600">·</span>
            <span>
              <strong className="text-white">Space</strong>{" "}
              {flightHud.hasBlasters ? "Fire Blasters" : "No Blasters Fitted"}
            </span>
            <span className="text-slate-600">·</span>
            <span>
              <strong className="text-white">Esc</strong> Tweak Ship
            </span>
          </div>

          {/* Right Touch Boost & Fire */}
          <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
            <button
              type="button"
              onPointerDown={() => {
                touchInputRef.current.boost = 1;
              }}
              onPointerUp={() => {
                touchInputRef.current.boost = 0;
              }}
              onPointerLeave={() => {
                touchInputRef.current.boost = 0;
              }}
              className="flex h-16 w-16 flex-col items-center justify-center rounded-2xl border border-sky-400/60 bg-sky-500/30 text-xs font-bold text-sky-100 active:bg-sky-500/60"
            >
              <Flame className="h-5 w-5" />
              BOOST
            </button>
            <button
              type="button"
              onPointerDown={() => {
                touchInputRef.current.fire = true;
              }}
              onPointerUp={() => {
                touchInputRef.current.fire = false;
              }}
              onPointerLeave={() => {
                touchInputRef.current.fire = false;
              }}
              className="flex h-16 w-16 flex-col items-center justify-center rounded-2xl border border-amber-400/60 bg-amber-500/30 text-xs font-bold text-amber-100 active:bg-amber-500/60"
            >
              <Zap className="h-5 w-5" />
              FIRE
            </button>
          </div>
        </div>
      )}

      {/* ── Flight Phase: Destroyed Run Summary Modal ────────────────────────── */}
      {phase === "flight" && flightHud.status === "destroyed" && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-slate-700/90 bg-slate-900/95 p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
              <Rocket className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-bold text-white">Hull Breached!</h2>
            <p className="mt-1 text-xs text-slate-400">
              Add shields on the nose or more blasters to clear asteroids.
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-slate-950/80 p-3">
              <div>
                <div className="text-[10px] uppercase text-slate-400">
                  Distance
                </div>
                <div className="font-mono text-lg font-bold text-sky-300">
                  {flightHud.distance}m
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">
                  Blasted
                </div>
                <div className="font-mono text-lg font-bold text-amber-300">
                  {flightHud.asteroidsDestroyed}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">
                  Score
                </div>
                <div className="font-mono text-lg font-bold text-emerald-300">
                  {flightHud.score}
                </div>
              </div>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={handleReturnToBuild}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 py-2.5 text-sm font-bold text-white transition hover:bg-slate-700"
              >
                <Wrench className="h-4 w-4" />
                Tweak Ship
              </button>
              <button
                type="button"
                onClick={handleLaunch}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 py-2.5 text-sm font-bold text-white shadow-lg shadow-sky-500/20 transition hover:from-sky-400 hover:to-indigo-400"
              >
                <Rocket className="h-4 w-4" />
                Relaunch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const StatRow: React.FC<{
  label: string;
  value: number;
  max: number;
  color: string;
  display?: string;
}> = ({ label, value, max, color, display }) => {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return (
    <div>
      <div className="mb-0.5 flex items-center justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-semibold text-slate-200">
          {display ?? value}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full rounded-full transition-all duration-200 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
