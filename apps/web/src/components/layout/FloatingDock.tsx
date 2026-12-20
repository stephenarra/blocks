"use client";

import { useRef, useState, type ReactNode } from "react";
import { Box } from "lucide-react";
import {
  CURATED_PALETTES,
  DEFAULT_PALETTE_FAMILY_ID,
  DETAIL_SCALES,
  MATERIAL_LIST,
  PROPORTION_PRESETS,
  dockPolicy,
  getExperienceProfile,
  getProportionPreset,
  listPartDefinitions,
  type DetailScale,
  type DockPolicy,
  type MaterialId,
  type PaletteFamilyId,
  type ProportionPresetId,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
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
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import { cn } from "@/lib/utils";
import { DRAW_MODE } from "@/stores/editor/store";
import { useActions, useLocalState } from "@/stores/editor/useStore";
import { ColorPicker } from "./ColorPicker";
import { ContextualPartBar } from "./ContextualPartBar";
import { STUDIO_SHAPE_KINDS } from "./studioCatalog";

const ALL_PARTS = listPartDefinitions();

const SCALE_LABELS: Record<DetailScale, string> = {
  1: "1×",
  0.5: "½×",
  0.25: "¼×",
};

const PILL_SWATCH_COUNT = 6;
const LONG_PRESS_MS = 480;

const sameHex = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

const brushLabel = (name: string) => `Set brush color ${name}`;

const isPresetId = (value: string): value is ProportionPresetId =>
  PROPORTION_PRESETS.some((preset) => preset.id === value);

const isMaterialId = (value: string): value is MaterialId =>
  MATERIAL_LIST.some((item) => item.id === value);

const DOCK_PILL_CLASS =
  "pointer-events-auto flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-full border border-slate-200/80 bg-white/92 px-1.5 py-1.5 shadow-xl backdrop-blur-xl [scrollbar-width:none]";

export interface FloatingDockProps {
  policy?: DockPolicy;
  pieces?: ReactNode;
  onOpenStudio?: () => void;
  hasActiveAdvancedSettings?: boolean;
  testId?: string;
  placement?: "overlay" | "inline";
}

export const FloatingDock = ({
  policy = dockPolicy(getExperienceProfile("studio")),
  placement,
  pieces,
  onOpenStudio,
  hasActiveAdvancedSettings = false,
  testId,
}: FloatingDockProps) => {
  const resolvedPlacement =
    placement ?? (policy.pieceSet === "shapes" ? "overlay" : "inline");

  if (resolvedPlacement === "inline") {
    return (
      <InlineFloatingDock testId={testId} pieceSet={policy.pieceSet}>
        {pieces}
      </InlineFloatingDock>
    );
  }

  return (
    <StudioFloatingDock
      policy={policy}
      pieces={pieces}
      onOpenStudio={onOpenStudio ?? (() => undefined)}
      hasActiveAdvancedSettings={hasActiveAdvancedSettings}
      testId={testId}
    />
  );
};

const InlineFloatingDock = ({
  children,
  testId,
  pieceSet,
}: {
  children?: ReactNode;
  testId?: string;
  pieceSet: DockPolicy["pieceSet"];
}) => (
  <div
    data-testid={testId}
    data-dock-piece-set={pieceSet}
    className="pointer-events-none flex w-full min-w-0 justify-center"
  >
    <Toolbar
      aria-label="Builder tools"
      className={cn(DOCK_PILL_CLASS, "min-w-0")}
    >
      {children}
    </Toolbar>
  </div>
);

const StudioFloatingDock = ({
  policy,
  pieces,
  onOpenStudio,
  hasActiveAdvancedSettings = false,
  testId,
}: {
  policy: DockPolicy;
  pieces?: ReactNode;
  onOpenStudio: () => void;
  hasActiveAdvancedSettings?: boolean;
  testId?: string;
}) => {
  const { symmetry, workplaneY, buildDragStyle } = useLocalState();
  const showDesign = policy.swatches && policy.pieceSet === "shapes";
  const showModifierDot =
    hasActiveAdvancedSettings ||
    Boolean(symmetry.x || symmetry.z || symmetry.radial4) ||
    workplaneY > 0 ||
    buildDragStyle === "brush" ||
    buildDragStyle === "box";

  return (
    <div
      data-testid={testId}
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <ContextualPartBar policy={policy} />
      <Toolbar aria-label="Builder tools" className={DOCK_PILL_CLASS}>
        {showDesign && <DesignPieces policy={policy} />}
        {pieces}
        {(showDesign || pieces) && (
          <ToolbarSeparator className="mx-0.5 h-6 w-px shrink-0 bg-slate-200" />
        )}
        <Button
          aria-label="More tools"
          onClick={onOpenStudio}
          className="relative flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-none bg-slate-900 px-3 text-sm font-semibold tracking-widest text-white hover:bg-slate-800"
        >
          <span aria-hidden="true">···</span>
          {showModifierDot && (
            <span
              data-testid="dock-modifier-dot"
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-slate-900"
            />
          )}
        </Button>
      </Toolbar>
    </div>
  );
};

const DesignPieces = ({ policy }: { policy: DockPolicy }) => (
  <>
    <SwatchCluster revealMaterials={policy.reveal.materials} />
    <ToolbarSeparator className="mx-0.5 h-6 w-px shrink-0 bg-slate-200" />
    <PieceChip showProportion={policy.proportion} />
  </>
);

const SwatchCluster = ({ revealMaterials }: { revealMaterials: boolean }) => {
  const { setColor } = useActions();
  const { color } = useLocalState();
  const [paletteId, setPaletteId] = useState<PaletteFamilyId>(
    DEFAULT_PALETTE_FAMILY_ID
  );
  const [colorsOpen, setColorsOpen] = useState(false);
  const [forceAdvanced, setForceAdvanced] = useState(false);
  const longPressTimer = useRef<number | null>(null);
  const suppressClick = useRef(false);

  const family =
    CURATED_PALETTES.find((item) => item.id === paletteId) ??
    CURATED_PALETTES[0]!;
  const pillSwatches = family.swatches.slice(0, PILL_SWATCH_COUNT);

  const clearLongPress = () => {
    if (longPressTimer.current != null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const openFullPicker = () => {
    setForceAdvanced(revealMaterials);
    setColorsOpen(true);
  };

  const startLongPress = () => {
    suppressClick.current = false;
    clearLongPress();
    longPressTimer.current = window.setTimeout(() => {
      suppressClick.current = true;
      openFullPicker();
    }, LONG_PRESS_MS);
  };

  return (
    <div className="flex shrink-0 items-center gap-1">
      {pillSwatches.map((swatch) => {
        const selected = sameHex(color, swatch.hex);
        return (
          <Button
            key={`${family.id}-${swatch.hex}`}
            aria-label={brushLabel(swatch.name)}
            aria-pressed={selected}
            onPointerDown={startLongPress}
            onPointerUp={clearLongPress}
            onPointerLeave={clearLongPress}
            onPointerCancel={clearLongPress}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              setColor(swatch.hex);
            }}
            className={cn(
              "h-11 w-11 shrink-0 rounded-full border-2 p-0 shadow-sm transition-transform active:scale-95",
              selected
                ? "border-slate-900 ring-2 ring-slate-900/25"
                : "border-white ring-1 ring-slate-300"
            )}
            style={{ backgroundColor: swatch.hex }}
          >
            <span className="sr-only">{swatch.name}</span>
          </Button>
        );
      })}
      <Popover
        presentation="auto"
        open={colorsOpen}
        onOpenChange={(open) => {
          setColorsOpen(open);
          if (!open) setForceAdvanced(false);
        }}
      >
        <PopoverTrigger
          render={
            <ToolbarButton
              aria-label="More colors"
              onPointerDown={startLongPress}
              onPointerUp={clearLongPress}
              onPointerLeave={clearLongPress}
              onPointerCancel={clearLongPress}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-none bg-slate-100 text-base font-semibold text-slate-500 hover:bg-slate-200"
            />
          }
        >
          <span aria-hidden="true">+</span>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={12}
          className="max-h-[80dvh] overflow-y-auto overscroll-contain p-4 data-[presentation=popover]:w-80 data-[presentation=popover]:max-w-[calc(100vw-1.5rem)] data-[presentation=sheet]:w-full"
        >
          <PopoverTitle className="mb-3 text-sm font-bold text-slate-900">
            Colors
          </PopoverTitle>
          <ColorPicker
            bare
            paletteId={paletteId}
            onPaletteChange={setPaletteId}
            allowCustom={revealMaterials}
            forceAdvanced={forceAdvanced && revealMaterials}
            onSelect={() => setColorsOpen(false)}
          />
          {revealMaterials && <MaterialRow />}
        </PopoverContent>
      </Popover>
    </div>
  );
};

const MaterialRow = () => {
  const { setMaterial } = useActions();
  const { material } = useLocalState();

  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        Material
      </div>
      <SegmentedControl
        aria-label="Material finish"
        value={material}
        onValueChange={(value) => {
          if (value && isMaterialId(value)) setMaterial(value);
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
  );
};

const PieceChip = ({ showProportion }: { showProportion: boolean }) => {
  const { setPartKind, setProportionPreset, setDetailScale, setMode } =
    useActions();
  const { proportionPresetId, partKind, detailScale } = useLocalState();
  const [open, setOpen] = useState(false);

  const preset = proportionPresetId
    ? getProportionPreset(proportionPresetId)
    : undefined;
  const shape = ALL_PARTS.find((part) => part.kind === partKind);
  const chipLabel =
    preset && preset.kind === partKind
      ? preset.label
      : (shape?.label ?? "Shape");

  return (
    <Popover
      presentation="auto"
      open={open}
      onOpenChange={setOpen}
    >
      <PopoverTrigger
        render={
          <ToolbarButton
            aria-label="Piece and proportion"
            className="flex h-11 max-w-[9.5rem] shrink-0 items-center gap-1.5 rounded-full border-none bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200/80"
          />
        }
      >
        <Box className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
        <span className="truncate">{chipLabel}</span>
        {showProportion && detailScale < 1 && (
          <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
            {SCALE_LABELS[detailScale]}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={12}
        className="max-h-[80dvh] overflow-y-auto overscroll-contain p-3 data-[presentation=popover]:w-[min(25rem,calc(100vw-1.5rem))] data-[presentation=sheet]:w-full"
      >
        <PopoverTitle className="mb-2 text-sm font-bold text-slate-900">
          Piece &amp; proportion
        </PopoverTitle>

        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Shape
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {STUDIO_SHAPE_KINDS.map((kind) => {
              const part = ALL_PARTS.find((item) => item.kind === kind);
              if (!part) return null;
              const active = partKind === part.kind;
              return (
                <Button
                  key={part.kind}
                  onClick={() => {
                    setPartKind(part.kind);
                    setMode(DRAW_MODE);
                    setOpen(false);
                  }}
                  className={cn(
                    "h-9 rounded-xl border text-xs font-semibold",
                    active
                      ? "border-slate-900 bg-slate-900 text-white hover:bg-slate-800"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  )}
                >
                  {part.label}
                </Button>
              );
            })}
          </div>
        </div>

        {showProportion && (
          <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Proportion
              </span>
              <SegmentedControl
                aria-label="Detail scale"
                value={String(detailScale)}
                onValueChange={(value) => {
                  const next = Number(value) as DetailScale;
                  if (DETAIL_SCALES.includes(next)) setDetailScale(next);
                }}
                className="grid w-40 grid-cols-3 rounded-full bg-slate-100 p-0.5"
              >
                <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                {DETAIL_SCALES.map((scale) => (
                  <SegmentedControlItem
                    key={scale}
                    value={String(scale)}
                    className="rounded-full py-1 text-xs font-bold text-slate-600 data-checked:text-blue-600"
                  >
                    {SCALE_LABELS[scale]}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
            <div className="overflow-x-auto pb-1 [scrollbar-width:none]">
              <SegmentedControl
                aria-label="Proportion"
                value={proportionPresetId}
                onValueChange={(value) => {
                  if (!value || !isPresetId(value)) return;
                  setProportionPreset(value);
                  setMode(DRAW_MODE);
                  setOpen(false);
                }}
                className="flex w-max min-w-full rounded-full bg-slate-100 p-0.5"
              >
                <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                {PROPORTION_PRESETS.map((item) => (
                  <SegmentedControlItem
                    key={item.id}
                    value={item.id}
                    className="shrink-0 rounded-full px-2.5 py-1.5 text-xs font-semibold text-slate-600 data-checked:text-slate-900"
                  >
                    {item.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
