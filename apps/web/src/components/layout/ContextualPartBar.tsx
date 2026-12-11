"use client";

import { useState } from "react";
import {
  BookmarkPlus,
  Copy,
  Paintbrush,
  Pipette,
  RotateCw,
  Scaling,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import { dockPolicy, getExperienceProfile, type DockPolicy } from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { toast } from "@ui-sdk/react/toast";
import {
  useActions,
  useLocalState,
  useSelectedAssembly,
  useSharedState,
} from "@/stores/editor/useStore";
import { PartInspector } from "./PartInspector";

const formatFactor = (n: number) => (n === 0.5 ? "½" : String(n));

const ringButtonClass =
  "flex h-11 shrink-0 items-center justify-center gap-1 rounded-full border-none px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100";

export const ContextualPartBar = ({
  policy = dockPolicy(getExperienceProfile("studio")),
}: {
  policy?: DockPolicy;
}) => {
  const { selected, color } = useLocalState();
  const { parts } = useSharedState();
  const selectedAssembly = useSelectedAssembly();
  const {
    rotatePart,
    stretchSelected,
    duplicateSelected,
    saveSelectionAsStamp,
    pickFromSelected,
    removeSelected,
    selectCubes,
    selectAssembly,
    rotateSelectedAssembly,
    setSelectedAssemblyPhysicsMode,
    ungroupSelectedAssembly,
    setColor,
  } = useActions();
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (selected.length === 0 && selectedAssembly) {
    const isDynamic = selectedAssembly.physicsMode === "dynamic";
    return (
      <Toolbar
        data-testid="contextual-assembly-bar"
        aria-label="Selected object actions"
        className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-purple-200/90 bg-white/95 px-2 py-1 shadow-xl backdrop-blur-xl"
      >
        <span className="px-1.5 text-[11px] font-bold text-purple-700">
          {selectedAssembly.name}
        </span>
        <ToolbarSeparator className="h-4 w-px bg-slate-200" />
        <Button
          aria-label="Rotate object 90 degrees"
          onClick={() => rotateSelectedAssembly("y", 1)}
          className={ringButtonClass}
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Rotate</span>
        </Button>
        <Button
          aria-label="Toggle object physics mode"
          onClick={() =>
            setSelectedAssemblyPhysicsMode(isDynamic ? "static" : "dynamic")
          }
          className={
            isDynamic
              ? "flex h-11 shrink-0 items-center justify-center rounded-full border-none bg-amber-50 px-2.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
              : "flex h-11 shrink-0 items-center justify-center rounded-full border-none bg-slate-100 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
          }
        >
          <span>{isDynamic ? "Dynamic" : "Static"}</span>
        </Button>
        <Button
          aria-label="Ungroup object into blocks"
          onClick={ungroupSelectedAssembly}
          className={ringButtonClass}
        >
          <Ungroup className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ungroup</span>
        </Button>
        <Button
          aria-label="Delete selected object"
          onClick={removeSelected}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border-none text-rose-600 hover:bg-rose-50"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        <Button
          aria-label="Clear object selection"
          onClick={() => selectAssembly(null)}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </Button>
      </Toolbar>
    );
  }

  if (selected.length === 0) return null;

  const firstId = selected[0];
  const firstPart = firstId ? parts[firstId] : undefined;
  const scale = firstPart?.scale ?? [1, 1, 1];

  return (
    <div className="pointer-events-auto flex w-full flex-col items-center gap-2">
      {detailsOpen && (
        <div className="flex w-[min(100%,20rem)] flex-col gap-2">
          <div className="flex items-center justify-center gap-1">
            <Button
              aria-label="Duplicate selected"
              onClick={duplicateSelected}
              className="flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Duplicate
            </Button>
            <Button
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
              className="flex h-8 items-center gap-1 rounded-full border border-purple-200 bg-white px-2.5 text-[11px] font-semibold text-purple-700 hover:bg-purple-50"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Save
            </Button>
            <Button
              aria-label="Match color, material and shape"
              onClick={pickFromSelected}
              className="flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Pipette className="h-3.5 w-3.5" aria-hidden="true" />
              Pick
            </Button>
          </div>
          {policy.reveal.inspector && (
            <PartInspector embedded showWires={policy.reveal.wires} />
          )}
        </div>
      )}
      <Toolbar
        data-testid="contextual-part-bar"
        aria-label="Selected part actions"
        className="flex max-w-full items-center gap-0.5 rounded-full border border-slate-200/90 bg-white/95 px-1.5 py-1 shadow-xl backdrop-blur-xl"
      >
        <span className="px-1.5 text-[11px] font-bold tabular-nums text-slate-500">
          {selected.length}
        </span>
        <Popover>
          <PopoverTrigger
            render={
              <Button aria-label="Stretch" className={ringButtonClass} />
            }
          >
            <Scaling className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Stretch</span>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            sideOffset={10}
            className="flex items-center gap-1 p-2"
          >
            <PopoverTitle className="sr-only">Stretch selection</PopoverTitle>
            <Button
              aria-label="Stretch width"
              onClick={() => stretchSelected("x")}
              className="h-9 rounded-full border border-slate-200 bg-white px-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50"
            >
              X:{formatFactor(scale[0])}×
            </Button>
            <Button
              aria-label="Stretch height"
              onClick={() => stretchSelected("y")}
              className="h-9 rounded-full border border-slate-200 bg-white px-2.5 text-xs font-bold text-emerald-600 hover:bg-emerald-50"
            >
              Y:{formatFactor(scale[1])}×
            </Button>
            <Button
              aria-label="Stretch depth"
              onClick={() => stretchSelected("z")}
              className="h-9 rounded-full border border-slate-200 bg-white px-2.5 text-xs font-bold text-blue-600 hover:bg-blue-50"
            >
              Z:{formatFactor(scale[2])}×
            </Button>
          </PopoverContent>
        </Popover>
        <Button
          aria-label="Rotate"
          onClick={() => rotatePart("y", 1)}
          className={ringButtonClass}
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Rotate</span>
        </Button>
        <Button
          aria-label="Paint"
          onClick={() => setColor(color)}
          className={ringButtonClass}
        >
          <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Paint</span>
        </Button>
        <Button
          aria-label="Delete"
          onClick={removeSelected}
          className="flex h-11 shrink-0 items-center justify-center gap-1 rounded-full border-none px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Delete</span>
        </Button>
        <ToolbarSeparator className="h-4 w-px bg-slate-200" />
        <Toggle
          aria-label="Selection details"
          pressed={detailsOpen}
          onPressedChange={setDetailsOpen}
          className="flex h-11 shrink-0 items-center rounded-full border-none px-2.5 text-xs font-semibold text-slate-500 data-pressed:bg-slate-100 data-pressed:text-slate-900"
        >
          Details
        </Toggle>
        <Button
          aria-label="Clear selection"
          onClick={() => selectCubes([])}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </Button>
      </Toolbar>
    </div>
  );
};
