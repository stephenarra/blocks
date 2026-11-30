"use client";

import React from "react";
import {
  Box,
  Circle,
  Eraser,
  Feather,
  Flame,
  FlipHorizontal2,
  Play,
  RotateCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Waves,
  Zap,
} from "lucide-react";
import {
  LITE_PART_SPECS,
  type LitePartKind,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import { DRAW_MODE, ERASE_MODE } from "@/stores/editor/store";
import { useActions, useLocalState, useSharedState } from "@/stores/editor/useStore";

const LITE_DOCK_PARTS: readonly LitePartKind[] = [
  "cockpit",
  "cube",
  "wedge",
  "wheel",
  "thruster",
  "bumper",
];

const PART_ICONS: Record<LitePartKind, React.ReactNode> = {
  cockpit: <Sparkles className="h-4 w-4" aria-hidden="true" />,
  cube: <Box className="h-4 w-4" aria-hidden="true" />,
  wedge: <Shield className="h-4 w-4" aria-hidden="true" />,
  wheel: <Circle className="h-4 w-4" aria-hidden="true" />,
  wing: <Feather className="h-4 w-4" aria-hidden="true" />,
  pontoon: <Waves className="h-4 w-4" aria-hidden="true" />,
  thruster: <Flame className="h-4 w-4" aria-hidden="true" />,
  bumper: <Zap className="h-4 w-4" aria-hidden="true" />,
};

export interface LiteDockProps {
  /** Optional part budget for timed / real-time game rounds */
  partBudget?: number;
  /** Optional callback to expand into full Studio tools */
  onExpandToStudio?: () => void;
}

export const LiteDock: React.FC<LiteDockProps> = ({
  partBudget,
  onExpandToStudio,
}) => {
  const {
    setMode,
    setPartKind,
    setColor,
    setMaterial,
    rotatePart,
    toggleSymmetry,
    togglePlayMode,
    setUiMode,
  } = useActions();
  const { mode, partKind, partRotation, symmetry, playMode } = useLocalState();
  const { parts } = useSharedState();

  const partCount = Object.keys(parts).length;
  const yDegrees = (partRotation[1] ?? 0) * 90;

  const handleSelectPart = (kind: LitePartKind) => {
    const spec = LITE_PART_SPECS[kind];
    setPartKind(kind);
    setColor(spec.color);
    setMaterial(spec.material);
    setMode(DRAW_MODE);
  };

  return (
    <div
      data-testid="lite-dock"
      className="pointer-events-auto fixed bottom-4 left-1/2 z-30 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-3xl border border-slate-200/90 bg-white/95 p-1.5 shadow-2xl backdrop-blur-xl sm:gap-2"
    >
      {/* Core Functional Parts */}
      <div className="flex items-center gap-1">
        {LITE_DOCK_PARTS.map((kind) => {
          const spec = LITE_PART_SPECS[kind];
          const active = mode === DRAW_MODE && partKind === kind;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => handleSelectPart(kind)}
              title={spec.shortHint}
              className={cn(
                "flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 text-[11px] font-bold transition-all active:scale-95",
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-slate-100/90 text-slate-700 hover:bg-slate-200/80"
              )}
            >
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full"
                style={{
                  backgroundColor: active ? spec.color : `${spec.color}22`,
                  color: active ? "#FFFFFF" : spec.color,
                }}
              >
                {PART_ICONS[kind]}
              </span>
              <span>{spec.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mx-0.5 h-7 w-px shrink-0 bg-slate-200" />

      {/* Erase + Mirror + Rotate */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setMode(mode === ERASE_MODE ? DRAW_MODE : ERASE_MODE)}
          className={cn(
            "flex h-12 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 text-[11px] font-bold transition-all active:scale-95",
            mode === ERASE_MODE
              ? "bg-rose-500 text-white shadow-sm"
              : "bg-slate-100/90 text-slate-700 hover:bg-rose-50 hover:text-rose-600"
          )}
        >
          <Eraser className="h-4 w-4" aria-hidden="true" />
          <span>Pop</span>
        </button>

        <button
          type="button"
          onClick={() => toggleSymmetry("x")}
          aria-pressed={symmetry.x}
          title="Mirror Left/Right"
          className={cn(
            "flex h-12 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 text-[11px] font-bold transition-all active:scale-95",
            symmetry.x
              ? "bg-sky-500 text-white shadow-sm"
              : "bg-slate-100/90 text-slate-700 hover:bg-slate-200/80"
          )}
        >
          <FlipHorizontal2 className="h-4 w-4" aria-hidden="true" />
          <span>Mirror</span>
        </button>

        <button
          type="button"
          onClick={() => rotatePart("y")}
          title="Rotate 90° (R)"
          className="flex h-12 min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-2xl bg-slate-100/90 px-2 text-[11px] font-bold text-slate-700 transition-all hover:bg-slate-200/80 active:scale-95"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          <span>{yDegrees}°</span>
        </button>
      </div>

      {typeof partBudget === "number" && (
        <div className="hidden shrink-0 rounded-xl bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold tabular-nums text-slate-600 sm:block">
          {partCount}/{partBudget}
        </div>
      )}

      <div className="mx-0.5 h-7 w-px shrink-0 bg-slate-200" />

      {/* Play / Stop */}
      <button
        type="button"
        onClick={togglePlayMode}
        className={cn(
          "flex h-12 shrink-0 items-center gap-1.5 rounded-2xl px-4 text-xs font-extrabold text-white shadow-sm transition-all active:scale-95",
          playMode
            ? "bg-rose-500 hover:bg-rose-600"
            : "bg-emerald-500 hover:bg-emerald-600"
        )}
      >
        {playMode ? (
          <>
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Edit</span>
          </>
        ) : (
          <>
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            <span>Play</span>
          </>
        )}
      </button>

      {/* Expand in-place to full Studio */}
      <button
        type="button"
        onClick={() => (onExpandToStudio ? onExpandToStudio() : setUiMode("studio"))}
        title="Expand to Full Studio"
        className="flex h-12 shrink-0 items-center gap-1 rounded-2xl bg-slate-100 px-2.5 text-[11px] font-bold text-slate-600 transition-all hover:bg-slate-200 hover:text-slate-900 active:scale-95"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden md:inline">Studio</span>
      </button>
    </div>
  );
};
