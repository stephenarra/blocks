"use client";

import {
  BookmarkPlus,
  Cable,
  Copy,
  Pipette,
  RotateCw,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import {
  getPartSensorConfig,
  isTriggerPartKind,
  isVisualSensorPartKind,
  SENSOR_TARGET_MODES,
  WIRE_MODE_COLORS,
  WIRE_TRIGGER_MODES,
  type SensorTargetMode,
  type WireTriggerMode,
} from "@blocks/core";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { toast } from "@ui-sdk/react/toast";
import {
  useActions,
  useLocalState,
  useSelectedAssembly,
  useSharedState,
} from "@/stores/editor/useStore";

const formatFactor = (n: number) => (n === 0.5 ? "½" : String(n));

const TARGET_LABELS: Record<SensorTargetMode, string> = {
  rival: "Rival",
  ground: "Ground",
  wall: "Wall",
  any: "Any",
};

const MODE_LABELS: Record<WireTriggerMode, string> = {
  while_active: "While Active",
  pulse: "Pulse 1s",
  toggle: "Toggle",
  invert: "Invert",
};

export const ContextualPartBar = () => {
  const { selected } = useLocalState();
  const { parts, wires } = useSharedState();
  const selectedAssembly = useSelectedAssembly();
  const {
    rotatePart,
    stretchSelected,
    duplicateSelected,
    saveSelectionAsStamp,
    pickFromSelected,
    removeSelected,
    selectCubes,
    updateSelectedProps,
    updateWire,
    startWireFromSelected,
    selectAssembly,
    rotateSelectedAssembly,
    setSelectedAssemblyPhysicsMode,
    ungroupSelectedAssembly,
  } = useActions();

  if (selected.length === 0 && selectedAssembly) {
    const isDynamic = selectedAssembly.physicsMode === "dynamic";
    return (
      <Toolbar
        data-testid="contextual-assembly-bar"
        aria-label="Selected object actions"
        className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-purple-200/90 bg-white/95 px-2 py-1 shadow-xl backdrop-blur-xl sm:rounded-full"
      >
        <span className="px-1.5 text-[11px] font-bold text-purple-700">
          {selectedAssembly.name}
        </span>

        <ToolbarSeparator className="hidden h-4 w-px bg-slate-200 sm:block" />

        <Tooltip>
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Rotate object 90 degrees"
                onClick={() => rotateSelectedAssembly("y", 1)}
                className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border-none px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:h-8 sm:min-w-0"
              />
            }
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Rotate</span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            Rotate 90° (R)
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Toggle object physics mode"
                onClick={() =>
                  setSelectedAssemblyPhysicsMode(isDynamic ? "static" : "dynamic")
                }
                className={
                  isDynamic
                    ? "flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-none bg-amber-50 px-2.5 text-xs font-bold text-amber-700 hover:bg-amber-100 sm:h-8 sm:min-w-0"
                    : "flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-none bg-slate-100 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200 sm:h-8 sm:min-w-0"
                }
              />
            }
          >
            <span>{isDynamic ? "Dynamic" : "Static"}</span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            Switch between Static and Dynamic physics
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Ungroup object into blocks"
                onClick={ungroupSelectedAssembly}
                className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border-none px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:h-8 sm:min-w-0"
              />
            }
          >
            <Ungroup className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Ungroup</span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            Break object into editable blocks
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Delete selected object"
                onClick={removeSelected}
                className="flex size-11 shrink-0 items-center justify-center rounded-full border-none text-rose-600 hover:bg-rose-50 sm:size-8"
              />
            }
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            Delete (Backspace)
          </TooltipContent>
        </Tooltip>

        <ToolbarButton
          aria-label="Clear object selection"
          onClick={() => selectAssembly(null)}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border-none text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:size-8"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </ToolbarButton>
      </Toolbar>
    );
  }

  if (selected.length === 0) return null;

  const firstId = selected[0];
  const firstPart = firstId ? parts[firstId] : undefined;
  const scale = firstPart?.scale ?? [1, 1, 1];
  const isSensor = Boolean(firstPart && isVisualSensorPartKind(firstPart.kind));
  const isTrigger = Boolean(firstPart && isTriggerPartKind(firstPart.kind));
  const sensorCfg = firstPart && isSensor ? getPartSensorConfig(firstPart) : null;

  const cycleTarget = () => {
    if (!firstId || !sensorCfg) return;
    const idx = SENSOR_TARGET_MODES.indexOf(sensorCfg.target);
    const nextTarget =
      SENSOR_TARGET_MODES[(idx + 1) % SENSOR_TARGET_MODES.length]!;
    updateSelectedProps({ target: nextTarget });
    for (const wire of Object.values(wires ?? {})) {
      if (wire.fromPartId === firstId) {
        updateWire(wire.id, { condition: { target: nextTarget } });
      }
    }
  };

  const cycleMode = () => {
    if (!firstId || !sensorCfg) return;
    const idx = WIRE_TRIGGER_MODES.indexOf(sensorCfg.mode);
    const nextMode =
      WIRE_TRIGGER_MODES[(idx + 1) % WIRE_TRIGGER_MODES.length]!;
    updateSelectedProps({ mode: nextMode });
    for (const wire of Object.values(wires ?? {})) {
      if (wire.fromPartId === firstId) {
        updateWire(wire.id, {
          condition: {
            mode: nextMode,
            ...(nextMode === "pulse" ? { pulseDurationSec: 1.0 } : {}),
          },
          color: WIRE_MODE_COLORS[nextMode],
        });
      }
    }
  };

  return (
    <Toolbar
      data-testid="contextual-part-bar"
      aria-label="Selected part actions"
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-blue-200/90 bg-white/95 px-2 py-1 shadow-xl backdrop-blur-xl sm:rounded-full"
    >
      <span className="px-1.5 text-[11px] font-bold text-blue-600">
        {selected.length} {selected.length === 1 ? "part" : "parts"}
      </span>

      {isTrigger && (
        <>
          <ToolbarSeparator className="hidden h-4 w-px bg-slate-200 sm:block" />
          <ToolbarButton
            aria-label="Wire trigger to action"
            onClick={startWireFromSelected}
            className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border-none bg-cyan-50 px-2.5 text-xs font-bold text-cyan-700 hover:bg-cyan-100 sm:h-8 sm:min-w-0"
          >
            <Cable className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Wire →</span>
          </ToolbarButton>
        </>
      )}

      {sensorCfg && (
        <div className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 p-0.5 text-[11px] font-bold">
          <ToolbarButton
            aria-label="Cycle sensor target"
            onClick={cycleTarget}
            className="h-10 rounded-full border-none bg-white px-2 text-rose-600 shadow-sm hover:bg-rose-50 sm:h-7"
          >
            When: {TARGET_LABELS[sensorCfg.target]}
          </ToolbarButton>
          <ToolbarButton
            aria-label="Cycle wire trigger mode"
            onClick={cycleMode}
            className="h-10 rounded-full border-none bg-white px-2 text-cyan-700 shadow-sm hover:bg-cyan-50 sm:h-7"
          >
            Do: {MODE_LABELS[sensorCfg.mode]}
          </ToolbarButton>
        </div>
      )}

      <ToolbarSeparator className="hidden h-4 w-px bg-slate-200 sm:block" />

      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Rotate selected 90 degrees"
              onClick={() => rotatePart("y", 1)}
              className="flex h-11 min-w-11 shrink-0 items-center justify-center sm:h-8 sm:min-w-0 gap-1 rounded-full border-none px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            />
          }
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Rotate</span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          Rotate 90° (R)
        </TooltipContent>
      </Tooltip>

      <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-slate-100 p-0.5 text-[11px] font-bold">
        <ToolbarButton
          aria-label="Stretch width X"
          onClick={() => stretchSelected("x")}
          className="h-11 min-w-11 rounded-full sm:h-8 sm:min-w-0 border-none bg-transparent px-2 text-rose-600 hover:bg-white"
        >
          X:{formatFactor(scale[0])}×
        </ToolbarButton>
        <ToolbarButton
          aria-label="Stretch height Y"
          onClick={() => stretchSelected("y")}
          className="h-11 min-w-11 rounded-full sm:h-8 sm:min-w-0 border-none bg-transparent px-2 text-emerald-600 hover:bg-white"
        >
          Y:{formatFactor(scale[1])}×
        </ToolbarButton>
        <ToolbarButton
          aria-label="Stretch length Z"
          onClick={() => stretchSelected("z")}
          className="h-11 min-w-11 rounded-full sm:h-8 sm:min-w-0 border-none bg-transparent px-2 text-blue-600 hover:bg-white"
        >
          Z:{formatFactor(scale[2])}×
        </ToolbarButton>
      </div>

      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Duplicate selected"
              onClick={duplicateSelected}
              className="flex size-11 shrink-0 sm:size-8 items-center justify-center rounded-full border-none text-slate-700 hover:bg-slate-100"
            />
          }
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          Duplicate upward
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Save selection as reusable stamp"
              onClick={() => {
                const saved = saveSelectionAsStamp();
                if (saved) {
                  toast({
                    title: `Saved "${saved.label}" to Stamps`,
                    description: "Tap anywhere to drop copies of it.",
                  });
                }
              }}
              className="flex h-11 min-w-11 shrink-0 items-center justify-center sm:h-8 sm:min-w-0 gap-1 rounded-full border-none px-2 text-xs font-semibold text-purple-700 hover:bg-purple-50"
            />
          }
        >
          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Save Stamp</span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          Save selection as custom Stamp
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Match color, material and shape"
              onClick={pickFromSelected}
              className="flex size-11 shrink-0 sm:size-8 items-center justify-center rounded-full border-none text-slate-700 hover:bg-slate-100"
            />
          }
        >
          <Pipette className="h-3.5 w-3.5" aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          Pick style
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Delete selected parts"
              onClick={removeSelected}
              className="flex size-11 shrink-0 sm:size-8 items-center justify-center rounded-full border-none text-rose-600 hover:bg-rose-50"
            />
          }
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          Delete (Backspace)
        </TooltipContent>
      </Tooltip>

      <ToolbarButton
        aria-label="Clear selection"
        onClick={() => selectCubes([])}
        className="flex size-11 shrink-0 sm:size-8 items-center justify-center rounded-full border-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </ToolbarButton>
    </Toolbar>
  );
};
