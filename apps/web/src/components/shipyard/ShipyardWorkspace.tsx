import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  AlertTriangle,
  Compass,
  Crosshair,
  Flame,
  FlipHorizontal2,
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
  dockPolicy,
  encodeSceneState,
  generateRoomCode,
  getExperienceProfile,
  getPartDefinition,
  rotateQuarterTurn,
  SHIP_BLUEPRINTS,
  type QuarterTurn,
  type ShipBlueprintId,
  type ShipPartKind,
  type SocketPlacementResult,
} from "@blocks/core";
import { useWorkshopDrafts } from "@/components/workshop/WorkshopDrafts";
import { WorkshopNavigation } from "@/components/workshop/WorkshopNavigation";
import { FloatingDock } from "@/components/layout/FloatingDock";
import { VariantsSheet } from "@/components/layout/VariantsSheet";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";
import { PENDING_ARENA_SHIP_KEY } from "@/components/viewer/PlayablePostcard";
import { ShipyardCanvas } from "@/components/shipyard/ShipyardCanvas";
import { useSceneDocument } from "@/components/viewport";
import { RocketRun } from "@/components/workshop/RocketRun";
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

const SHIPYARD_DOCK_POLICY = dockPolicy(getExperienceProfile("shipyard"));

export const ShipyardWorkspace: React.FC = () => {
  const router = useRouter();
  const { data: session } = useSession();
  const [phase, setPhase] = useState<"build" | "flight">("build");
  const {
    shipParts: [draftParts, setDraftParts],
    shipBlueprint: [activeBlueprint, setActiveBlueprint],
  } = useWorkshopDrafts();

  const { parts, dispatch, replaceParts, undo, redo, canUndo } =
    useSceneDocument(() => {
      const base = createDefaultSceneState();
      base.parts = draftParts;
      return base;
    });

  useEffect(() => {
    setDraftParts(parts);
  }, [parts, setDraftParts]);

  const savePostcardMutation = api.model.create.useMutation({
    onSuccess: (created) => {
      void router.push(`/m/${created.id}`);
    },
  });

  const handleSavePostcard = useCallback(() => {
    if (!session?.user) {
      void signInApp({ callbackUrl: getExperienceProfile("shipyard").route });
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

  const diagnostics = useMemo(() => analyzeShip(parts), [parts]);

  const handleLoadBlueprint = useCallback(
    (id: ShipBlueprintId) => {
      replaceParts(createShipSceneFromBlueprint(id).parts, {
        recordHistory: true,
      });
      setActiveBlueprint(id);
      setManualRotation(null);
      setRemoveMode(false);
      playSnapSound();
    },
    [replaceParts, setActiveBlueprint]
  );

  const handlePlaceAtSocket = useCallback(
    (placement: SocketPlacementResult) => {
      const def = getPartDefinition(activePartKind);
      const color = def.ship?.defaultColor ?? "#CBD5E1";
      const material = def.ship?.defaultMaterial ?? "matte";

      setActiveBlueprint(null);

      const hasMirror = Boolean(
        placement.mirrorPosition &&
          placement.mirrorRotation &&
          coordKey(placement.mirrorPosition) !== coordKey(placement.position)
      );
      const sameRotation =
        hasMirror &&
        placement.mirrorRotation &&
        placement.mirrorRotation[0] === placement.rotation[0] &&
        placement.mirrorRotation[1] === placement.rotation[1] &&
        placement.mirrorRotation[2] === placement.rotation[2];

      if (hasMirror && sameRotation && placement.mirrorPosition) {
        dispatch({
          type: "add_parts",
          positions: [[...placement.position], [...placement.mirrorPosition]],
          rotation: [...placement.rotation],
          kind: activePartKind,
          color,
          layer: DEFAULT_LAYER_ID,
          material,
        });
      } else {
        dispatch({
          type: "add_parts",
          positions: [[...placement.position]],
          rotation: [...placement.rotation],
          kind: activePartKind,
          color,
          layer: DEFAULT_LAYER_ID,
          material,
        });
        if (hasMirror && placement.mirrorPosition && placement.mirrorRotation) {
          dispatch({
            type: "add_parts",
            positions: [[...placement.mirrorPosition]],
            rotation: [...placement.mirrorRotation],
            kind: activePartKind,
            color,
            layer: DEFAULT_LAYER_ID,
            material,
          });
        }
      }

      playSnapSound();
    },
    [activePartKind, dispatch, setActiveBlueprint]
  );

  const handleRemovePart = useCallback(
    (partId: string) => {
      const target = parts[partId];
      if (!target || getPartDefinition(target.kind).ship?.isCore) return;

      setActiveBlueprint(null);

      const idsToRemove = [partId];
      if (mirrorX && target.position[0] !== 0) {
        const mirrorKey = coordKey([
          -target.position[0],
          target.position[1],
          target.position[2],
        ]);
        for (const [id, p] of Object.entries(parts)) {
          if (
            id !== partId &&
            coordKey(p.position) === mirrorKey &&
            !getPartDefinition(p.kind).ship?.isCore
          ) {
            idsToRemove.push(id);
            break;
          }
        }
      }

      dispatch({ type: "remove_parts", ids: idsToRemove });
      playEraseSound();
    },
    [dispatch, mirrorX, parts, setActiveBlueprint]
  );

  const handleUndo = useCallback(() => {
    if (undo()) {
      setActiveBlueprint(null);
      playUndoSound();
    }
  }, [setActiveBlueprint, undo]);

  const handleRedo = useCallback(() => {
    if (redo()) {
      setActiveBlueprint(null);
      playUndoSound();
    }
  }, [redo, setActiveBlueprint]);

  const handleLaunch = useCallback(() => {
    if (!diagnostics.hasCore) return;
    setPhase("flight");
    playLaunchSound();
  }, [diagnostics.hasCore]);

  const handleReturnToBuild = useCallback(() => {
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

      if (phase === "flight") return;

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
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.code === "Space" && !(e.target instanceof HTMLElement && e.target.closest("button, a"))) {
        e.preventDefault();
        handleLaunch();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, handleLaunch, handleUndo, handleRedo]);

  const activeDef = getPartDefinition(activePartKind);

  // Clamp thrust imbalance onto [-1, 1] for the visual Balance Gauge
  const balanceOffsetPct =
    50 + Math.max(-44, Math.min(44, -diagnostics.thrustImbalance * 14));
  const isBalanced = Math.abs(diagnostics.thrustImbalance) <= 0.65;

  if (phase === "flight") {
    return <RocketRun parts={parts} attachment="ports" onExit={handleReturnToBuild} />;
  }

  return (
    <div data-touch-chrome="" className="relative h-[100dvh] w-full overflow-hidden bg-[#060913] text-slate-100">
      {/* Full-Bleed 3D Space Dock / Flight Canvas */}
      <ShipyardCanvas
        parts={parts}
        diagnostics={diagnostics}
        activePartKind={activePartKind}
        removeMode={removeMode}
        mirrorX={mirrorX}
        manualRotation={manualRotation}
        onPlaceAtSocket={handlePlaceAtSocket}
        onRemovePart={handleRemovePart}
        onHoverPlacementChange={setHoverPlacement}
      />

      {/* ── Top Floating Bar ─────────────────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4">
        {/* Left: Back + Title + Blueprints */}
        <div className="pointer-events-auto flex items-center gap-2">
          <WorkshopNavigation />
          <VariantsSheet side="bottom" className="shrink-0" />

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
        </div>

        {/* Right: Build and launch actions */}
        <div className="pointer-events-auto flex items-center gap-2">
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
            disabled={!canUndo}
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
        </div>
      </div>

      {/* ── Build Phase: Left Compact Diagnostics Card ───────────────────────── */}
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

      {/* ── Build Phase: Bottom Tactile Part Dock ────────────────────────────── */}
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

        <FloatingDock
          policy={SHIPYARD_DOCK_POLICY}
          placement="inline"
          pieces={
            <>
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
                    className={`relative flex min-w-[62px] shrink-0 flex-col items-center gap-1 rounded-xl px-2.5 py-2 transition ${
                      selected
                        ? "bg-sky-600 text-white ring-1 ring-sky-700"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-950"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: item.accent }}
                    />
                    <Icon className="h-4 w-4" />
                    <span className="text-[11px] font-semibold">{item.label}</span>
                    <span
                      className={`absolute right-1 top-1 hidden font-mono text-[9px] sm:block ${
                        selected ? "text-sky-100" : "text-slate-500"
                      }`}
                    >
                      {item.shortcut}
                    </span>
                  </button>
                );
              })}

              <div className="mx-0.5 h-10 w-px shrink-0 bg-slate-200" />

              <button
                type="button"
                onClick={() => {
                  setManualRotation((prev) =>
                    rotateQuarterTurn(prev ?? [0, 0, 0], "y", 1)
                  );
                  playRotateSound();
                }}
                className="flex min-w-[54px] shrink-0 flex-col items-center gap-1 rounded-xl px-2.5 py-2 text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
                title="Rotate Part (R)"
              >
                <RotateCw className="h-4 w-4" />
                <span className="text-[11px] font-semibold">Rotate</span>
              </button>

              <button
                type="button"
                onClick={() => setRemoveMode((v) => !v)}
                aria-pressed={removeMode}
                className={`flex min-w-[54px] shrink-0 flex-col items-center gap-1 rounded-xl px-2.5 py-2 transition ${
                  removeMode
                    ? "bg-rose-600 text-white ring-1 ring-rose-700"
                    : "text-slate-700 hover:bg-rose-50 hover:text-rose-700"
                }`}
                title="Remove Mode (X)"
              >
                <Trash2 className="h-4 w-4" />
                <span className="text-[11px] font-semibold">Pop</span>
              </button>
            </>
          }
        />
      </div>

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
