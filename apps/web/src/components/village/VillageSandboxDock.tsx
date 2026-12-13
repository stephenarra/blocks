import { Redo2, Undo2 } from "lucide-react";
import {
  VILLAGE_COLORS,
  VILLAGE_COLOR_SPECS,
  type VillageBuildingKind,
  type VillageColorId,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import {
  BUILD_KINDS,
  FOCUS,
  GLASS,
  segmentClass,
  TERRA_BRUSHES,
  TOOLS,
} from "@/components/village/hudTheme";
import type { VillageTerraBrush, VillageTool } from "@/components/village/useVillageStore";

export function VillageSandboxDock({
  tool,
  setTool,
  buildKind,
  setBuildKind,
  buildColor,
  setBuildColor,
  terraBrush,
  setTerraBrush,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  tool: VillageTool;
  setTool: (tool: VillageTool) => void;
  buildKind: VillageBuildingKind;
  setBuildKind: (kind: VillageBuildingKind) => void;
  buildColor: VillageColorId;
  setBuildColor: (color: VillageColorId) => void;
  terraBrush: VillageTerraBrush;
  setTerraBrush: (brush: VillageTerraBrush) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const hint = TOOLS.find((item) => item.id === tool)?.hint ?? "";

  return (
    <>
      {tool === "build" ? (
        <div
          className={cn(
            GLASS,
            "pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          )}
        >
          {BUILD_KINDS.map((item) => {
            const Icon = item.icon;
            const selected = buildKind === item.kind;
            return (
              <button
                key={item.kind}
                type="button"
                aria-pressed={selected}
                onClick={() => setBuildKind(item.kind)}
                className={segmentClass(selected)}
              >
                <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                {item.label}
              </button>
            );
          })}
          <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-[#e4d6c4]" />
          {VILLAGE_COLORS.map((color) => {
            const spec = VILLAGE_COLOR_SPECS[color];
            const selected = buildColor === color;
            return (
              <button
                key={color}
                type="button"
                aria-label={spec.label}
                aria-pressed={selected}
                onClick={() => setBuildColor(color)}
                className={cn(
                  "h-11 w-11 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgba(60,52,44,0.18)]",
                  FOCUS,
                  selected && "ring-2 ring-[#3c342c] ring-offset-2 ring-offset-[#f6efe4]"
                )}
                style={{ backgroundColor: spec.roofHex }}
              />
            );
          })}
        </div>
      ) : null}

      {tool === "terra" ? (
        <div
          className={cn(
            GLASS,
            "pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          )}
        >
          {TERRA_BRUSHES.map((item) => {
            const Icon = item.icon;
            const selected = terraBrush === item.brush;
            return (
              <button
                key={item.brush}
                type="button"
                aria-pressed={selected}
                onClick={() => setTerraBrush(item.brush)}
                className={segmentClass(selected)}
              >
                <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}

      <p
        className="pointer-events-none w-max max-w-[calc(100vw-1.5rem)] truncate rounded-full bg-[rgba(255,248,238,0.72)] px-3 py-1.5 text-center text-[11px] font-medium text-[#7a6e62] shadow-[0_4px_16px_rgba(72,52,32,0.08)] backdrop-blur-md sm:text-xs"
        title={hint}
      >
        {hint}
      </p>

      <div
        role="toolbar"
        aria-label="Village tools"
        className={cn(
          GLASS,
          "pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        )}
      >
        {TOOLS.map((item) => {
          const Icon = item.icon;
          const selected = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setTool(item.id)}
              className={segmentClass(selected)}
            >
              <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
              {item.label}
            </button>
          );
        })}
        <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-[#e4d6c4]" />
        <button
          type="button"
          aria-label="Undo"
          onClick={onUndo}
          disabled={!canUndo}
          className={cn(segmentClass(false), "w-11 px-0 disabled:opacity-40")}
        >
          <Undo2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          aria-label="Redo"
          onClick={onRedo}
          disabled={!canRedo}
          className={cn(segmentClass(false), "w-11 px-0 disabled:opacity-40")}
        >
          <Redo2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>
    </>
  );
}
