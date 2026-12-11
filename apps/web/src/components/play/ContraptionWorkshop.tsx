import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Compass,
  Crosshair,
  Flame,
  FlipHorizontal2,
  Redo2,
  Shield,
  Sparkles,
  Trash2,
  Undo2,
  Wrench,
} from "lucide-react";
import {
  analyzeShip,
  coordKey,
  createDefaultSceneState,
  createShipSceneFromBlueprint,
  DEFAULT_LAYER_ID,
  getPartDefinition,
  SHIP_BLUEPRINTS,
  type Part,
  type ShipBlueprintId,
  type ShipPartKind,
  type SocketPlacementResult,
} from "@blocks/core";
import { ShipyardCanvas } from "@/components/shipyard/ShipyardCanvas";
import { useSceneDocument } from "@/components/viewport";
import { PENDING_ARENA_SHIP_KEY } from "@/components/viewer/PlayablePostcard";
import { playEraseSound, playSnapSound, playUndoSound } from "@/lib/sound";

const WORKSHOP_PARTS: ReadonlyArray<{
  kind: ShipPartKind;
  label: string;
  accent: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { kind: "hull", label: "Hull", accent: "#CBD5E1", icon: Wrench },
  { kind: "wing", label: "Wing", accent: "#F97316", icon: Sparkles },
  { kind: "thruster", label: "Thruster", accent: "#EF4444", icon: Flame },
  { kind: "gyro", label: "Gyro", accent: "#A855F7", icon: Compass },
  { kind: "blaster", label: "Blaster", accent: "#FACC15", icon: Crosshair },
  { kind: "shield", label: "Shield", accent: "#22D3EE", icon: Shield },
];

interface ContraptionWorkshopProps {
  budgetMax: number;
  timeLeftSec: number | null;
  isReady: boolean;
  readyCount: number;
  totalPlayers: number;
  onSubmit: (name: string, parts: Record<string, Part>) => void;
}

export default function ContraptionWorkshop({
  budgetMax,
  timeLeftSec,
  isReady,
  readyCount,
  totalPlayers,
  onSubmit,
}: ContraptionWorkshopProps) {
  const [craftName, setCraftName] = useState("My Battle Craft");
  const { parts, dispatch, replaceParts, undo, redo, canUndo, canRedo } =
    useSceneDocument(() => {
      if (typeof window !== "undefined") {
        try {
          const raw = sessionStorage.getItem(PENDING_ARENA_SHIP_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              name?: string;
              parts?: Record<string, Part>;
            };
            if (parsed.parts && Object.keys(parsed.parts).length > 0) {
              const base = createDefaultSceneState();
              base.parts = parsed.parts;
              return base;
            }
          }
        } catch {
          // Fallback to starter blueprint
        }
      }
      return createShipSceneFromBlueprint("dart");
    });

  // Keep name in sync if sessionStorage had one
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem(PENDING_ARENA_SHIP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { name?: string };
        if (parsed.name) setCraftName(parsed.name);
        sessionStorage.removeItem(PENDING_ARENA_SHIP_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  const [activePartKind, setActivePartKind] = useState<ShipPartKind>("blaster");
  const [removeMode, setRemoveMode] = useState(false);
  const [mirrorX, setMirrorX] = useState(true);

  const diagnostics = useMemo(() => analyzeShip(parts), [parts]);
  const partCount = Object.keys(parts).length;
  const maxParts = Math.max(12, budgetMax);

  const handleLoadBlueprint = (bpId: ShipBlueprintId) => {
    replaceParts(createShipSceneFromBlueprint(bpId).parts, {
      recordHistory: true,
    });
    playSnapSound();
  };

  const handleSocketClick = useCallback(
    (placement: SocketPlacementResult) => {
      if (placement.status === "invalid") return;
      const hasMirror = Boolean(
        placement.mirrorPosition &&
          placement.mirrorRotation &&
          coordKey(placement.mirrorPosition) !== coordKey(placement.position)
      );
      const needed = hasMirror ? 2 : 1;
      if (partCount + needed > maxParts) return;

      const def = getPartDefinition(activePartKind);
      const color = def.ship?.defaultColor ?? "#CBD5E1";
      const material = def.ship?.defaultMaterial ?? "matte";

      const sameRotation =
        hasMirror &&
        placement.mirrorRotation &&
        placement.mirrorRotation[0] === placement.rotation[0] &&
        placement.mirrorRotation[1] === placement.rotation[1] &&
        placement.mirrorRotation[2] === placement.rotation[2];

      if (hasMirror && sameRotation && placement.mirrorPosition) {
        dispatch({
          type: "add_parts",
          positions: [placement.position, placement.mirrorPosition],
          color,
          layer: DEFAULT_LAYER_ID,
          kind: activePartKind,
          material,
          rotation: placement.rotation,
        });
      } else {
        dispatch({
          type: "add_parts",
          positions: [placement.position],
          color,
          layer: DEFAULT_LAYER_ID,
          kind: activePartKind,
          material,
          rotation: placement.rotation,
        });
        if (hasMirror && placement.mirrorPosition && placement.mirrorRotation) {
          dispatch({
            type: "add_parts",
            positions: [placement.mirrorPosition],
            color,
            layer: DEFAULT_LAYER_ID,
            kind: activePartKind,
            material,
            rotation: placement.mirrorRotation,
          });
        }
      }
      playSnapSound();
    },
    [activePartKind, dispatch, maxParts, partCount]
  );

  const handlePartRemove = useCallback(
    (partId: string) => {
      const target = parts[partId];
      if (!target || target.kind === "core") return;
      dispatch({ type: "remove_parts", ids: [partId] });
      playEraseSound();
    },
    [dispatch, parts]
  );

  const handleUndo = useCallback(() => {
    if (undo()) playUndoSound();
  }, [undo]);

  const handleRedo = useCallback(() => {
    if (redo()) playUndoSound();
  }, [redo]);

  const noopHover = useCallback(() => {}, []);

  return (
    <div className="relative h-full w-full">
      <ShipyardCanvas
        parts={parts}
        diagnostics={diagnostics}
        activePartKind={activePartKind}
        removeMode={removeMode}
        mirrorX={mirrorX}
        manualRotation={null}
        onPlaceAtSocket={handleSocketClick}
        onRemovePart={handlePartRemove}
        onHoverPlacementChange={noopHover}
      />

      {/* Top-Left Workshop Status & Blueprints */}
      <div className="pointer-events-auto absolute left-4 top-20 z-20 flex flex-col gap-2 rounded-2xl border border-white/15 bg-slate-900/90 p-3 backdrop-blur-md">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-black uppercase tracking-wider text-amber-300">
            Workshop Phase
          </span>
          {timeLeftSec !== null && (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-black text-amber-300">
              {timeLeftSec}s
            </span>
          )}
        </div>
        <input
          type="text"
          value={craftName}
          maxLength={32}
          onChange={(e) => setCraftName(e.target.value)}
          className="rounded-lg border border-white/10 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-white focus:border-sky-400 focus:outline-none"
          placeholder="Name your craft..."
        />
        <div className="flex flex-wrap gap-1.5">
          {SHIP_BLUEPRINTS.map((bp) => (
            <button
              key={bp.id}
              type="button"
              onClick={() => handleLoadBlueprint(bp.id)}
              className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-semibold capitalize text-slate-200 hover:bg-white/15"
            >
              {bp.label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-300">
          <span>
            Parts: <strong>{partCount}</strong>/{maxParts}
          </span>
          <span>
            Thrust: <strong>{diagnostics.totalThrust}</strong> · Guns:{" "}
            <strong>{diagnostics.totalFirepower}</strong>
          </span>
        </div>
      </div>

      {/* Bottom Part Dock + Lock-In Button */}
      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-3">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-slate-900/90 p-2 shadow-2xl backdrop-blur-md">
          {WORKSHOP_PARTS.map((item) => {
            const Icon = item.icon;
            const active = !removeMode && activePartKind === item.kind;
            return (
              <button
                key={item.kind}
                type="button"
                onClick={() => {
                  setRemoveMode(false);
                  setActivePartKind(item.kind);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  active
                    ? "bg-white text-slate-950 shadow"
                    : "bg-white/5 text-slate-200 hover:bg-white/15"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setRemoveMode((r) => !r)}
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
              removeMode
                ? "bg-rose-500 text-white"
                : "bg-white/5 text-slate-300 hover:bg-white/15"
            }`}
            title="Remove part"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setMirrorX((m) => !m)}
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
              mirrorX
                ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50"
                : "bg-white/5 text-slate-400 hover:bg-white/15"
            }`}
            title="Toggle Mirror X symmetry"
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/15 disabled:opacity-40"
            title="Undo"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/15 disabled:opacity-40"
            title="Redo"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onSubmit(craftName, parts)}
            className={`ml-1 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black shadow-lg transition active:scale-95 ${
              isReady
                ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                : "bg-amber-400 text-slate-950 hover:bg-amber-300"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {isReady
                ? `Ready (${readyCount}/${totalPlayers})`
                : `Lock In & Battle (${readyCount}/${totalPlayers})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
