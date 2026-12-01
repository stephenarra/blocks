"use client";

import { BookmarkPlus, Copy, Pipette, RotateCw, Trash2, X } from "lucide-react";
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
  useSharedState,
} from "@/stores/editor/useStore";

const formatFactor = (n: number) => (n === 0.5 ? "½" : String(n));

export const ContextualPartBar = () => {
  const { selected } = useLocalState();
  const { parts } = useSharedState();
  const {
    rotatePart,
    stretchSelected,
    duplicateSelected,
    saveSelectionAsStamp,
    pickFromSelected,
    removeSelected,
    selectCubes,
  } = useActions();

  if (selected.length === 0) return null;

  const firstPart = selected[0] ? parts[selected[0]] : undefined;
  const scale = firstPart?.scale ?? [1, 1, 1];

  return (
    <Toolbar
      data-testid="contextual-part-bar"
      aria-label="Selected part actions"
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-blue-200/90 bg-white/95 px-2 py-1 shadow-xl backdrop-blur-xl sm:rounded-full"
    >
      <span className="px-1.5 text-[11px] font-bold text-blue-600">
        {selected.length} {selected.length === 1 ? "part" : "parts"}
      </span>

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
