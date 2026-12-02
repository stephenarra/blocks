"use client";

import { useState } from "react";
import {
  Box,
  Cable,
  Component,
  Eraser,
  Magnet,
  MousePointer2,
  Paintbrush,
  Pencil,
  Pipette,
  RotateCw,
  SlidersHorizontal,
} from "lucide-react";
import {
  DETAIL_SCALES,
  MATERIAL_LIST,
  listPartDefinitions,
  listStampDefinitions,
  type DetailScale,
  type MaterialId,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/react/color-picker";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { cn } from "@/lib/utils";
import {
  COLOR_MODE,
  DRAW_MODE,
  ERASE_MODE,
  SELECT_MODE,
  STAMP_MODE,
  WIRE_MODE,
} from "@/stores/editor/store";
import {
  useActions,
  useLocalState,
  useUsedColors,
} from "@/stores/editor/useStore";
import { ContextualPartBar } from "./ContextualPartBar";
import { TOYBOX_PALETTES } from "./ColorPicker";

const ALL_PARTS = listPartDefinitions();

// Layer 1 (Build): 6 iconic core shapes visible immediately — zero clutter on mobile
const CORE_SHAPE_KINDS = [
  "cube",
  "wedge",
  "sphere",
  "cylinder",
  "dome",
  "plate",
] as const;

// Grouped extra shapes revealed on demand ("More shapes")
const EXTRA_SHAPE_GROUPS: ReadonlyArray<{
  label: string;
  kinds: readonly string[];
}> = [
  { label: "Slopes & Curves", kinds: ["corner_wedge", "stairs", "cone", "pyramid"] },
  { label: "Structures & Tech", kinds: ["arch", "ring", "capsule", "chute"] },
  {
    label: "Creature & Flair",
    kinds: [
      "dorsal_fin",
      "tail_fin",
      "eye",
      "fang",
      "horn",
      "canopy",
      "exhaust_pipe",
    ],
  },
];

// Layer 2 (Gadgets): tactile toy mechanisms & bots — no logic-gate jargon
const GADGET_PART_KINDS = [
  "switch",
  "pressure_plate",
  "lamp",
  "motor",
  "piston",
  "thruster",
  "booster_xl",
  "sawblade",
  "flipper_arm",
  "drill_cone",
  "launcher",
  "spawner",
  "bumper",
  "patrol_bot",
  "turret",
] as const;

// Layer 3 (Logic): digital engineering chips tucked into their own opt-in tab
const LOGIC_PART_KINDS = [
  "and_gate",
  "or_gate",
  "xor_gate",
  "not_gate",
  "clock",
  "delay",
] as const;

const CURATED_PART_STYLE: Record<
  string,
  { color: string; material: MaterialId }
> = {
  pressure_plate: { color: "#EC4899", material: "emissive" },
  switch: { color: "#06B6D4", material: "glossy" },
  clock: { color: "#8B5CF6", material: "glossy" },
  and_gate: { color: "#3B82F6", material: "glossy" },
  or_gate: { color: "#10B981", material: "glossy" },
  not_gate: { color: "#F59E0B", material: "glossy" },
  xor_gate: { color: "#6366F1", material: "glossy" },
  delay: { color: "#14B8A6", material: "glossy" },
  lamp: { color: "#FACC15", material: "emissive" },
  piston: { color: "#F97316", material: "metallic" },
  motor: { color: "#F59E0B", material: "metallic" },
  launcher: { color: "#F97316", material: "metallic" },
  spawner: { color: "#F59E0B", material: "metallic" },
  bumper: { color: "#F43F5E", material: "emissive" },
  patrol_bot: { color: "#22C55E", material: "glossy" },
  turret: { color: "#38BDF8", material: "metallic" },
  thruster: { color: "#EF4444", material: "metallic" },
  chute: { color: "#CBD5E1", material: "glossy" },
  sphere: { color: "#F97316", material: "glossy" },
};

const ALL_SYMBOLS = listStampDefinitions();
const STARTER_SETS = ALL_SYMBOLS.filter((s) => s.category === "chassis");
const QUICK_STAMPS = ALL_SYMBOLS.filter((s) => s.category !== "chassis");

const SCALE_LABELS: Record<DetailScale, string> = {
  1: "1×",
  0.5: "½×",
  0.25: "¼×",
};

interface BuilderDockProps {
  onOpenStudio: () => void;
  hasActiveAdvancedSettings: boolean;
}

export const BuilderDock = ({
  onOpenStudio,
  hasActiveAdvancedSettings,
}: BuilderDockProps) => {
  const {
    setMode,
    setPartKind,
    setStampId,
    setDetailScale,
    rotatePart,
    toggleAutoOrient,
    setColor,
    setMaterial,
  } = useActions();
  const {
    mode,
    color,
    material,
    partKind,
    partRotation,
    detailScale,
    autoOrient,
    activeStampId,
  } = useLocalState();
  const usedColors = useUsedColors();

  const [shapesOpen, setShapesOpen] = useState(false);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [paletteId, setPaletteId] = useState<string>("toybox");
  const [kitId, setKitId] = useState<"build" | "gadgets" | "logic">("build");
  const [showMoreShapes, setShowMoreShapes] = useState(false);
  const [showCustomColor, setShowCustomColor] = useState(false);

  const activePartLabel =
    ALL_PARTS.find((p) => p.kind === partKind)?.label ?? "Block";
  const activeSymbolLabel =
    ALL_SYMBOLS.find((s) => s.id === activeStampId)?.label ?? "Symbol";
  const isStampMode = mode === STAMP_MODE;
  const isWireMode = mode === WIRE_MODE;
  const yDegrees = (partRotation[1] ?? 0) * 90;
  const primaryToolValue =
    mode === SELECT_MODE ||
    mode === DRAW_MODE ||
    mode === COLOR_MODE ||
    mode === ERASE_MODE
      ? mode
      : null;

  const pickCuratedPart = (kind: string) => {
    setPartKind(kind);
    const style = CURATED_PART_STYLE[kind];
    if (style) {
      setColor(style.color);
      setMaterial(style.material);
    }
    setMode(DRAW_MODE);
    setShapesOpen(false);
  };

  const activePalette =
    TOYBOX_PALETTES.find((p) => p.id === paletteId) ?? TOYBOX_PALETTES[0];

  return (
    <div
      data-testid="builder-dock"
      className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)]"
    >
      <ContextualPartBar />
      <Toolbar
        aria-label="Builder tools"
        className="pointer-events-auto grid w-full max-w-sm grid-cols-[minmax(0,1fr)_repeat(3,auto)] items-center gap-1.5 rounded-3xl border border-slate-200/90 bg-white/92 p-2 shadow-xl backdrop-blur-xl sm:w-auto sm:max-w-full sm:flex sm:flex-nowrap sm:rounded-full"
      >
        <SegmentedControl
          aria-label="Primary tool"
          value={primaryToolValue}
          onValueChange={(value) => {
            if (
              value === SELECT_MODE ||
              value === DRAW_MODE ||
              value === COLOR_MODE ||
              value === ERASE_MODE
            ) {
              setMode(value);
            }
          }}
          className="col-span-full grid w-full shrink-0 grid-cols-4 items-center sm:flex sm:w-auto"
        >
          <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
          <SegmentedControlItem
            value={SELECT_MODE}
            className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-xs text-slate-600 transition-colors sm:flex-row sm:gap-1.5 sm:px-3 data-checked:text-indigo-600"
          >
            <MousePointer2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Select</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value={DRAW_MODE}
            className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-xs text-slate-600 transition-colors sm:flex-row sm:gap-1.5 sm:px-3 data-checked:text-blue-600"
          >
            <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Build</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value={COLOR_MODE}
            className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-xs text-slate-600 transition-colors sm:flex-row sm:gap-1.5 sm:px-3 data-checked:text-blue-600"
          >
            <Paintbrush className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Paint</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value={ERASE_MODE}
            className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-xs text-slate-600 transition-colors sm:flex-row sm:gap-1.5 sm:px-3 data-checked:text-rose-600"
          >
            <Eraser className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Erase</span>
          </SegmentedControlItem>
        </SegmentedControl>

        <ToolbarSeparator className="hidden h-6 w-px shrink-0 bg-slate-200 sm:block" />

        <Popover
          presentation="auto"
          open={shapesOpen}
          onOpenChange={setShapesOpen}
        >
          <PopoverTrigger
            render={
              <ToolbarButton
                aria-label="Parts and symbols"
                className={cn(
                  "flex h-11 min-w-0 items-center gap-1.5 rounded-full border-none px-3 text-xs font-semibold transition-colors",
                  isWireMode
                    ? "bg-cyan-600 text-white hover:bg-cyan-700"
                    : isStampMode
                      ? "bg-purple-600 text-white hover:bg-purple-700"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                )}
              />
            }
          >
            {isWireMode ? (
              <Cable className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : isStampMode ? (
              <Component className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Box className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            )}
            <span className="max-w-[74px] truncate">
              {isWireMode
                ? "Wire"
                : isStampMode
                  ? activeSymbolLabel
                  : activePartLabel}
            </span>
            {detailScale < 1 && !isStampMode && !isWireMode && (
              <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                {SCALE_LABELS[detailScale]}
              </span>
            )}
          </PopoverTrigger>
          <PopoverContent
            side="top"
            sideOffset={12}
            className="max-h-[80dvh] overflow-y-auto overscroll-contain p-4 data-[presentation=popover]:w-80 data-[presentation=popover]:max-w-[calc(100vw-1.5rem)] data-[presentation=sheet]:w-full"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <PopoverTitle className="text-sm font-bold text-slate-900">
                Parts &amp; Symbols
              </PopoverTitle>
              <Toggle
                aria-label="Magnetic snap to surface"
                pressed={autoOrient}
                onPressedChange={toggleAutoOrient}
                className="flex h-7 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 data-pressed:border-blue-500 data-pressed:bg-blue-50 data-pressed:text-blue-700"
              >
                <Magnet className="h-3 w-3" aria-hidden="true" />
                <span>Snap</span>
              </Toggle>
            </div>

            <Tabs defaultValue="parts" className="flex flex-col gap-3">
              <TabsList
                aria-label="Part catalog"
                className="grid grid-cols-2 rounded-full bg-slate-100 p-0.5"
              >
                <TabsTab
                  value="parts"
                  className="rounded-full py-1.5 text-xs font-semibold text-slate-600 data-selected:bg-white data-selected:text-slate-900 data-selected:shadow-sm"
                >
                  Parts
                </TabsTab>
                <TabsTab
                  value="symbols"
                  className="rounded-full py-1.5 text-xs font-semibold text-slate-600 data-selected:bg-white data-selected:text-slate-900 data-selected:shadow-sm"
                >
                  Symbols
                </TabsTab>
              </TabsList>

              <TabsPanel value="parts" className="flex flex-col gap-3">
                {/* 3-Layer Progressive Disclosure: Build -> Gadgets -> Logic */}
                <div className="flex items-center gap-1 rounded-full bg-slate-100 p-0.5">
                  {(
                    [
                      { id: "build", label: "Build" },
                      { id: "gadgets", label: "Gadgets" },
                      { id: "logic", label: "Logic" },
                    ] as const
                  ).map((kit) => (
                    <button
                      key={kit.id}
                      type="button"
                      onClick={() => setKitId(kit.id)}
                      className={cn(
                        "flex-1 rounded-full py-1 text-[11px] font-bold transition-colors",
                        kitId === kit.id
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      )}
                    >
                      {kit.label}
                    </button>
                  ))}
                </div>

                {kitId === "build" && (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Detail Size
                      </span>
                      <SegmentedControl
                        aria-label="Detail scale"
                        value={String(detailScale)}
                        onValueChange={(value) => {
                          const next = Number(value) as DetailScale;
                          if (DETAIL_SCALES.includes(next)) setDetailScale(next);
                        }}
                        className="col-span-full grid w-full shrink-0 grid-cols-4 items-center sm:flex sm:w-auto"
                      >
                        <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                        {DETAIL_SCALES.map((scale) => (
                          <SegmentedControlItem
                            key={scale}
                            value={String(scale)}
                            className="rounded-full px-2.5 py-1 text-xs font-bold text-slate-600 data-checked:text-blue-600"
                          >
                            {SCALE_LABELS[scale]}
                          </SegmentedControlItem>
                        ))}
                      </SegmentedControl>
                    </div>

                    {/* 6 Iconic Core Shapes */}
                    <div className="grid grid-cols-3 gap-1.5">
                      {CORE_SHAPE_KINDS.map((kind) => {
                        const part = ALL_PARTS.find((p) => p.kind === kind);
                        if (!part) return null;
                        const active = !isStampMode && partKind === part.kind;
                        return (
                          <Button
                            key={part.kind}
                            onClick={() => {
                              setPartKind(part.kind);
                              setMode(DRAW_MODE);
                              setShapesOpen(false);
                            }}
                            className={cn(
                              "h-10 rounded-xl border text-xs font-semibold transition-all active:scale-95",
                              active
                                ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                            )}
                          >
                            {part.label}
                          </Button>
                        );
                      })}
                    </div>

                    {/* Collapsible Grouped Extra Shapes */}
                    <button
                      type="button"
                      onClick={() => setShowMoreShapes((prev) => !prev)}
                      className="flex items-center justify-between rounded-xl border border-dashed border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
                    >
                      <span>More shapes</span>
                      <span>{showMoreShapes ? "Hide" : "+8"}</span>
                    </button>

                    {showMoreShapes && (
                      <div className="max-h-[180px] space-y-2.5 overflow-y-auto pr-0.5">
                        {EXTRA_SHAPE_GROUPS.map((group) => (
                          <div key={group.label} className="space-y-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              {group.label}
                            </span>
                            <div className="grid grid-cols-3 gap-1.5">
                              {group.kinds.map((kind) => {
                                const part = ALL_PARTS.find((p) => p.kind === kind);
                                if (!part) return null;
                                const active = !isStampMode && partKind === part.kind;
                                return (
                                  <Button
                                    key={part.kind}
                                    onClick={() => {
                                      setPartKind(part.kind);
                                      setMode(DRAW_MODE);
                                      setShapesOpen(false);
                                    }}
                                    className={cn(
                                      "h-8 rounded-xl border text-[11px] font-semibold transition-all active:scale-95",
                                      active
                                        ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                                    )}
                                  >
                                    {part.label}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {kitId === "gadgets" && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[11px] text-slate-500">
                      Interactive gadgets &amp; connectors — pick{" "}
                      <span className="font-semibold text-cyan-700">Wire</span>{" "}
                      to link switches to motors, pistons, or lamps.
                    </p>
                    <div className="grid max-h-[220px] grid-cols-2 gap-1.5 overflow-y-auto">
                      <Button
                        onClick={() => {
                          setMode(WIRE_MODE);
                          setShapesOpen(false);
                        }}
                        className={cn(
                          "flex h-9 items-center justify-start gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                          isWireMode
                            ? "border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700"
                            : "border-cyan-200 bg-cyan-50 text-cyan-800 hover:bg-cyan-100"
                        )}
                      >
                        <Cable className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Wire</span>
                      </Button>
                      {GADGET_PART_KINDS.map((kind) => {
                        const part = ALL_PARTS.find((p) => p.kind === kind);
                        if (!part) return null;
                        const active = !isStampMode && !isWireMode && partKind === part.kind;
                        const swatch = CURATED_PART_STYLE[kind]?.color;
                        return (
                          <Button
                            key={part.kind}
                            onClick={() => pickCuratedPart(part.kind)}
                            className={cn(
                              "flex h-9 items-center justify-start gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                              active
                                ? "border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700"
                                : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                            )}
                          >
                            {swatch && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10"
                                style={{ backgroundColor: swatch }}
                              />
                            )}
                            <span className="truncate">{part.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {kitId === "logic" && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[11px] text-slate-500">
                      Digital logic chips &amp; timers for circuit boards and timed relays.
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        onClick={() => {
                          setMode(WIRE_MODE);
                          setShapesOpen(false);
                        }}
                        className={cn(
                          "flex h-9 items-center justify-start gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                          isWireMode
                            ? "border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700"
                            : "border-cyan-200 bg-cyan-50 text-cyan-800 hover:bg-cyan-100"
                        )}
                      >
                        <Cable className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Wire</span>
                      </Button>
                      {LOGIC_PART_KINDS.map((kind) => {
                        const part = ALL_PARTS.find((p) => p.kind === kind);
                        if (!part) return null;
                        const active = !isStampMode && !isWireMode && partKind === part.kind;
                        const swatch = CURATED_PART_STYLE[kind]?.color;
                        return (
                          <Button
                            key={part.kind}
                            onClick={() => pickCuratedPart(part.kind)}
                            className={cn(
                              "flex h-9 items-center justify-start gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                              active
                                ? "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700"
                                : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                            )}
                          >
                            {swatch && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10"
                                style={{ backgroundColor: swatch }}
                              />
                            )}
                            <span className="truncate">{part.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </TabsPanel>

              <TabsPanel value="symbols" className="flex flex-col gap-2.5">
                <div className="max-h-[250px] space-y-3 overflow-y-auto pr-0.5">
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Playable Starter Sets
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {STARTER_SETS.map((symbol) => {
                        const active = isStampMode && activeStampId === symbol.id;
                        return (
                          <Button
                            key={symbol.id}
                            onClick={() => {
                              setStampId(symbol.id);
                              setMode(STAMP_MODE);
                              setShapesOpen(false);
                            }}
                            className={cn(
                              "h-9 justify-start gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                              active
                                ? "border-purple-600 bg-purple-600 text-white hover:bg-purple-700"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                            )}
                          >
                            <Component className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                            <span className="truncate">{symbol.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Quick Stamps
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {QUICK_STAMPS.map((symbol) => {
                        const active = isStampMode && activeStampId === symbol.id;
                        return (
                          <Button
                            key={symbol.id}
                            onClick={() => {
                              setStampId(symbol.id);
                              setMode(STAMP_MODE);
                              setShapesOpen(false);
                            }}
                            className={cn(
                              "h-9 justify-start gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                              active
                                ? "border-purple-600 bg-purple-600 text-white hover:bg-purple-700"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                            )}
                          >
                            <Component className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                            <span className="truncate">{symbol.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </TabsPanel>
            </Tabs>
          </PopoverContent>
        </Popover>

        <Popover
          presentation="auto"
          open={colorsOpen}
          onOpenChange={setColorsOpen}
        >
          <PopoverTrigger
            render={
              <ToolbarButton
                aria-label="Color and material"
                className="flex size-11 shrink-0 items-center justify-center rounded-full border-none bg-slate-100 p-0 hover:bg-slate-200/80"
              />
            }
          >
            <span
              className="h-6 w-6 rounded-full border-2 border-white shadow-sm ring-1 ring-slate-300"
              style={{ backgroundColor: color }}
            />
          </PopoverTrigger>
          <PopoverContent
            side="top"
            sideOffset={12}
            className="max-h-[80dvh] overflow-y-auto overscroll-contain p-4 data-[presentation=popover]:w-80 data-[presentation=popover]:max-w-[calc(100vw-1.5rem)] data-[presentation=sheet]:w-full"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <PopoverTitle className="text-sm font-bold text-slate-900">
                Color &amp; Finish
              </PopoverTitle>
              <Button
                onClick={() => setShowCustomColor((prev) => !prev)}
                className="h-7 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-blue-600 hover:bg-slate-50"
              >
                {showCustomColor ? "Palettes" : "Custom"}
              </Button>
            </div>

            <ColorPicker
              aria-label="Block color"
              value={color}
              format="hex"
              onValueChange={(next) => setColor(next)}
              className="flex flex-col gap-3"
            >
              {showCustomColor ? (
                <div className="flex flex-col gap-2.5">
                  <ColorPickerArea className="h-36 w-full rounded-xl">
                    <ColorPickerAreaThumb />
                  </ColorPickerArea>
                  <ColorPickerSlider channel="hue" className="h-3.5 rounded-full">
                    <ColorPickerSliderThumb />
                  </ColorPickerSlider>
                  <div className="flex items-center gap-2">
                    <ColorPickerInput
                      aria-label="Hex color"
                      className="flex-1 rounded-lg text-xs font-mono"
                    />
                    <ColorPickerEyeDropper
                      aria-label="Pick color from screen"
                      className="rounded-lg data-unsupported:hidden"
                    >
                      <Pipette className="h-4 w-4" aria-hidden="true" />
                    </ColorPickerEyeDropper>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <SegmentedControl
                    aria-label="Color palette"
                    value={paletteId}
                    onValueChange={(value) => {
                      if (value) setPaletteId(value);
                    }}
                    className="grid grid-cols-4 rounded-full bg-slate-100 p-0.5"
                  >
                    <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                    {TOYBOX_PALETTES.map((palette) => (
                      <SegmentedControlItem
                        key={palette.id}
                        value={palette.id}
                        className="rounded-full py-1 text-[11px] font-semibold text-slate-600 data-checked:text-slate-900"
                      >
                        {palette.label}
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>

                  <ColorPickerSwatches
                    aria-label={`${activePalette.label} swatches`}
                    className="grid grid-cols-5 gap-2"
                  >
                    {activePalette.colors.map((swatch) => (
                      <ColorPickerSwatchItem
                        key={swatch}
                        value={swatch}
                        onClick={() => setColorsOpen(false)}
                        className="h-9 w-full rounded-xl border-2 border-white shadow-sm ring-1 ring-slate-200 transition-transform active:scale-95 data-selected:scale-105 data-selected:ring-2 data-selected:ring-blue-600"
                      />
                    ))}
                  </ColorPickerSwatches>

                  {usedColors.length > 0 && (
                    <div className="flex flex-col gap-1.5 pt-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        In Scene
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {usedColors.slice(0, 10).map((used) => (
                          <Button
                            key={used}
                            aria-label={`Use scene color ${used}`}
                            onClick={() => {
                              setColor(used);
                              setColorsOpen(false);
                            }}
                            className="h-6 w-6 rounded-full border-2 border-white p-0 shadow-sm ring-1 ring-slate-200"
                            style={{ backgroundColor: used }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </ColorPicker>

            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Material Finish
              </div>
              <SegmentedControl
                aria-label="Material finish"
                value={material}
                onValueChange={(value) => {
                  if (value) setMaterial(value as MaterialId);
                }}
                className="grid grid-cols-5 rounded-full bg-slate-100 p-0.5"
              >
                <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                {MATERIAL_LIST.map((item) => (
                  <SegmentedControlItem
                    key={item.id}
                    value={item.id}
                    className="rounded-full py-1 text-[11px] font-semibold text-slate-600 data-checked:text-blue-600"
                  >
                    {item.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          </PopoverContent>
        </Popover>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label="Rotate shape 90 degrees"
                onClick={() => rotatePart("y", 1)}
                className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border-none bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/80"
              />
            }
          >
            <RotateCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            {yDegrees > 0 && (
              <span className="tabular-nums text-[11px]">{yDegrees}°</span>
            )}
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={10}>
            Rotate 90° (R)
          </TooltipContent>
        </Tooltip>

        <ToolbarSeparator className="hidden h-6 w-px shrink-0 bg-slate-200 sm:block" />

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label="Studio settings and advanced tools"
                onClick={onOpenStudio}
                className="relative flex size-11 shrink-0 items-center justify-center rounded-full border-none bg-slate-900 text-white hover:bg-slate-800"
              />
            }
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            {hasActiveAdvancedSettings && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-blue-400 ring-2 ring-slate-900"
              />
            )}
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={10}>
            Studio &amp; More
          </TooltipContent>
        </Tooltip>
      </Toolbar>
    </div>
  );
};
