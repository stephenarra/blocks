"use client";

import { useEffect, useState } from "react";
import {
  Box,
  Cable,
  Eraser,
  Magnet,
  MousePointer2,
  Paintbrush,
  Pencil,
  Pipette,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Stamp,
} from "lucide-react";
import {
  DEFAULT_WORKSPACE_MODE,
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
import { toast } from "@ui-sdk/react/toast";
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
  useSharedState,
  useUsedColors,
} from "@/stores/editor/useStore";
import { TOYBOX_PALETTES } from "./ColorPicker";

const SHAPE_PARTS = listPartDefinitions("shape");
const ALL_PARTS = listPartDefinitions();
const CIRCUIT_KIT_KINDS = [
  "pressure_plate",
  "switch",
  "lamp",
  "launcher",
  "spawner",
  "chute",
  "sphere",
  "bumper",
] as const;
const DEFENSE_KIT_KINDS = [
  "patrol_bot",
  "turret",
  "thruster",
  "bumper",
  "pressure_plate",
] as const;

const CURATED_PART_STYLE: Record<
  string,
  { color: string; material: MaterialId }
> = {
  pressure_plate: { color: "#EC4899", material: "emissive" },
  switch: { color: "#06B6D4", material: "glossy" },
  lamp: { color: "#FACC15", material: "emissive" },
  launcher: { color: "#F97316", material: "metallic" },
  spawner: { color: "#F59E0B", material: "metallic" },
  bumper: { color: "#F43F5E", material: "emissive" },
  patrol_bot: { color: "#22C55E", material: "glossy" },
  turret: { color: "#38BDF8", material: "metallic" },
  thruster: { color: "#EF4444", material: "metallic" },
  chute: { color: "#CBD5E1", material: "glossy" },
  sphere: { color: "#F97316", material: "glossy" },
};

const STARTER_CHASSIS = listStampDefinitions("chassis");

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
    placeStamp,
    focusCamera,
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
  const { workspaceMode: rawWorkspaceMode } = useSharedState();
  const workspaceMode = rawWorkspaceMode ?? DEFAULT_WORKSPACE_MODE;
  const usedColors = useUsedColors();

  const [shapesOpen, setShapesOpen] = useState(false);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [paletteId, setPaletteId] = useState<string>("toybox");
  const [kitId, setKitId] = useState<"circuits" | "defense" | "sculpt">(
    workspaceMode === "sculpt" ? "sculpt" : "circuits"
  );
  const [showCustomColor, setShowCustomColor] = useState(false);

  useEffect(() => {
    setKitId(workspaceMode === "sculpt" ? "sculpt" : "circuits");
  }, [workspaceMode]);

  const kitbashStamps = listStampDefinitions().filter(
    (s) => s.category !== "chassis"
  );
  const activePartLabel =
    ALL_PARTS.find((p) => p.kind === partKind)?.label ?? "Block";
  const activeStampLabel =
    kitbashStamps.find((s) => s.id === activeStampId)?.label ?? "Stamp";
  const isStampMode = mode === STAMP_MODE;
  const yDegrees = (partRotation[1] ?? 0) * 90;
  const primaryToolValue =
    mode === SELECT_MODE ||
    mode === DRAW_MODE ||
    mode === WIRE_MODE ||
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
      className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3 pb-[env(safe-area-inset-bottom)]"
    >
      <Toolbar
        aria-label="Builder tools"
        className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/92 px-2 py-1.5 shadow-xl backdrop-blur-xl"
      >
        <SegmentedControl
          aria-label="Primary tool"
          value={primaryToolValue}
          onValueChange={(value) => {
            if (
              value === SELECT_MODE ||
              value === DRAW_MODE ||
              value === WIRE_MODE ||
              value === COLOR_MODE ||
              value === ERASE_MODE
            ) {
              setMode(value);
            }
          }}
          className="flex items-center rounded-full bg-slate-100 p-0.5"
        >
          <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
          <SegmentedControlItem
            value={SELECT_MODE}
            className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 transition-colors data-checked:text-indigo-600"
          >
            <MousePointer2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Select</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value={DRAW_MODE}
            className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 transition-colors data-checked:text-blue-600"
          >
            <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Build</span>
          </SegmentedControlItem>
          {workspaceMode !== "sculpt" && (
            <SegmentedControlItem
              value={WIRE_MODE}
              className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 transition-colors data-checked:text-cyan-600"
            >
              <Cable className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Wire</span>
            </SegmentedControlItem>
          )}
          <SegmentedControlItem
            value={COLOR_MODE}
            className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 transition-colors data-checked:text-blue-600"
          >
            <Paintbrush className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Paint</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value={ERASE_MODE}
            className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 transition-colors data-checked:text-rose-600"
          >
            <Eraser className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Erase</span>
          </SegmentedControlItem>
        </SegmentedControl>

        <ToolbarSeparator className="h-6 w-px bg-slate-200" />

        <Popover
          presentation="auto"
          open={shapesOpen}
          onOpenChange={setShapesOpen}
        >
          <PopoverTrigger
            render={
              <ToolbarButton
                aria-label="Shapes and stamps"
                className={cn(
                  "flex h-10 items-center gap-1.5 rounded-full border-none px-3 text-xs font-semibold transition-colors",
                  isStampMode
                    ? "bg-purple-600 text-white hover:bg-purple-700"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                )}
              />
            }
          >
            {isStampMode ? (
              <Stamp className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Box className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            )}
            <span className="max-w-[68px] truncate">
              {isStampMode ? activeStampLabel : activePartLabel}
            </span>
            {detailScale < 1 && !isStampMode && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                {SCALE_LABELS[detailScale]}
              </span>
            )}
          </PopoverTrigger>
          <PopoverContent
            side="top"
            sideOffset={12}
            className="w-[320px] max-w-[calc(100vw-1.5rem)] p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <PopoverTitle className="text-sm font-bold text-slate-900">
                Parts &amp; Starters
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

            <Tabs defaultValue="shapes" className="flex flex-col gap-3">
              <TabsList
                aria-label="Part catalog"
                className="grid grid-cols-3 rounded-full bg-slate-100 p-0.5"
              >
                <TabsTab
                  value="shapes"
                  className="rounded-full py-1.5 text-xs font-semibold text-slate-600 data-selected:bg-white data-selected:text-slate-900 data-selected:shadow-sm"
                >
                  Shapes
                </TabsTab>
                <TabsTab
                  value="stamps"
                  className="rounded-full py-1.5 text-xs font-semibold text-slate-600 data-selected:bg-white data-selected:text-slate-900 data-selected:shadow-sm"
                >
                  Stamps
                </TabsTab>
                <TabsTab
                  value="starters"
                  className="rounded-full py-1.5 text-xs font-semibold text-slate-600 data-selected:bg-white data-selected:text-slate-900 data-selected:shadow-sm"
                >
                  Starters
                </TabsTab>
              </TabsList>

              <TabsPanel value="shapes" className="flex flex-col gap-3">
                {/* Cohesive Experience Kit Selector */}
                <div className="flex items-center gap-1 rounded-full bg-slate-100 p-0.5">
                  {(
                    [
                      { id: "circuits", label: "Circuits" },
                      { id: "defense", label: "Bots" },
                      { id: "sculpt", label: "Sculpt" },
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

                {kitId === "sculpt" && (
                  <>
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
                        className="flex items-center rounded-full bg-slate-100 p-0.5"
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
                    <div className="grid grid-cols-3 gap-1.5">
                      {SHAPE_PARTS.map((part) => {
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
                              "h-9 rounded-xl border text-xs font-semibold transition-all active:scale-95",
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
                  </>
                )}

                {kitId === "circuits" && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[11px] text-slate-500">
                      Place Sensors &amp; Actuators, then use{" "}
                      <span className="font-semibold text-cyan-700">Wire (W)</span>{" "}
                      to link them with glowing cables.
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {CIRCUIT_KIT_KINDS.map((kind) => {
                        const part = ALL_PARTS.find((p) => p.kind === kind);
                        if (!part) return null;
                        const active = !isStampMode && partKind === part.kind;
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

                {kitId === "defense" && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[11px] text-slate-500">
                      Autonomous bots &amp; defense pieces that come alive in Play Mode.
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {DEFENSE_KIT_KINDS.map((kind) => {
                        const part = ALL_PARTS.find((p) => p.kind === kind);
                        if (!part) return null;
                        const active = !isStampMode && partKind === part.kind;
                        const swatch = CURATED_PART_STYLE[kind]?.color;
                        return (
                          <Button
                            key={part.kind}
                            onClick={() => pickCuratedPart(part.kind)}
                            className={cn(
                              "flex h-9 items-center justify-start gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95",
                              active
                                ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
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

              <TabsPanel value="stamps" className="grid max-h-[260px] grid-cols-2 gap-1.5 overflow-y-auto">
                {kitbashStamps.map((stamp) => {
                  const active = isStampMode && activeStampId === stamp.id;
                  return (
                    <Button
                      key={stamp.id}
                      onClick={() => {
                        setStampId(stamp.id);
                        setMode(STAMP_MODE);
                        setShapesOpen(false);
                      }}
                      className={cn(
                        "h-10 rounded-xl border text-xs font-semibold transition-all active:scale-95",
                        active
                          ? "border-purple-600 bg-purple-600 text-white hover:bg-purple-700"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      )}
                    >
                      {stamp.label}
                    </Button>
                  );
                })}
              </TabsPanel>

              <TabsPanel value="starters" className="flex flex-col gap-2">
                <p className="text-xs text-slate-500">
                  Drop a starter base in the center to riff on immediately.
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {STARTER_CHASSIS.map((chassis) => (
                    <Button
                      key={chassis.id}
                      onClick={() => {
                        placeStamp([0, 0, 0], chassis.id);
                        focusCamera([0, 1, 0]);
                        setShapesOpen(false);
                        toast.success(`Spawned ${chassis.label}`);
                      }}
                      className="h-10 justify-start gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{chassis.label}</span>
                    </Button>
                  ))}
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
                className="flex h-10 w-10 items-center justify-center rounded-full border-none bg-slate-100 p-0 hover:bg-slate-200/80"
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
            className="w-[320px] max-w-[calc(100vw-1.5rem)] p-4"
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
                className="flex h-10 items-center gap-1 rounded-full border-none bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/80"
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

        <ToolbarSeparator className="h-6 w-px bg-slate-200" />

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label="Studio settings and advanced tools"
                onClick={onOpenStudio}
                className="relative flex h-10 w-10 items-center justify-center rounded-full border-none bg-slate-900 text-white hover:bg-slate-800"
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
