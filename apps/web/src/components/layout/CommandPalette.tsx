"use client";

import { useEffect } from "react";
import {
  Box,
  FlipHorizontal2,
  Orbit,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stamp,
  Sun,
} from "lucide-react";
import {
  listPartDefinitions,
  listStampDefinitions,
  type ExecutionMode,
} from "@blocks/core";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandSeparator,
} from "@ui-sdk/react/command";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { toast } from "@ui-sdk/react/toast";
import { ENVIRONMENT_LIST } from "@/components/editor/environments";
import { DRAW_MODE, STAMP_MODE } from "@/stores/editor/store";
import { useActions, useLocalState } from "@/stores/editor/useStore";

const SHAPE_PARTS = listPartDefinitions("shape");
const KITBASH_STAMPS = listStampDefinitions().filter(
  (s) => s.category !== "chassis"
);
const STARTER_CHASSIS = listStampDefinitions("chassis");

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenStudio: () => void;
}

export const CommandPalette = ({
  open,
  onOpenChange,
  onOpenStudio,
}: CommandPaletteProps) => {
  const {
    setMode,
    setPartKind,
    setStampId,
    placeStamp,
    focusCamera,
    recenterCamera,
    togglePlayMode,
    toggleSymmetry,
    setEnvironment,
    setExecutionMode,
  } = useActions();
  const { playMode } = useLocalState();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const handleAction = (value: string) => {
    if (value.startsWith("shape:")) {
      const kind = value.slice("shape:".length);
      setPartKind(kind as Parameters<typeof setPartKind>[0]);
      setMode(DRAW_MODE);
    } else if (value.startsWith("stamp:")) {
      const id = value.slice("stamp:".length);
      setStampId(id);
      setMode(STAMP_MODE);
    } else if (value.startsWith("chassis:")) {
      const id = value.slice("chassis:".length);
      const chassis = STARTER_CHASSIS.find((c) => c.id === id);
      placeStamp([0, 0, 0], id);
      focusCamera([0, 1, 0]);
      if (chassis) toast.success(`Spawned ${chassis.label}`);
    } else if (value.startsWith("env:")) {
      const id = value.slice("env:".length) as "studio" | "toybox" | "night";
      setEnvironment(id);
    } else if (value.startsWith("exec:")) {
      const id = value.slice("exec:".length) as ExecutionMode;
      setExecutionMode(id);
    } else if (value === "action:play") {
      togglePlayMode();
    } else if (value === "action:recenter") {
      recenterCamera();
    } else if (value === "action:mirror-x") {
      toggleSymmetry("x");
    } else if (value === "action:radial-4") {
      toggleSymmetry("radial4");
    } else if (value === "action:studio") {
      onOpenStudio();
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="bg-slate-900/30 backdrop-blur-[2px]" />
      <DialogContent
        keepMounted
        className="w-[480px] max-w-[calc(100vw-1.5rem)] overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Quick actions</DialogTitle>
        <Command onAction={handleAction} className="border-none shadow-none">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2.5">
            <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <CommandInput
              aria-label="Search shapes, stamps, and actions"
              placeholder="Jump to shape, starter, symmetry, lighting…"
              className="h-8 flex-1 border-none bg-transparent text-sm outline-none"
            />
          </div>
          <CommandEmpty className="py-8 text-center text-xs text-slate-500">
            Nothing matches that search.
          </CommandEmpty>
          <CommandList className="max-h-[340px] overflow-y-auto p-2">
            <CommandGroup>
              <CommandGroupLabel className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Quick Actions
              </CommandGroupLabel>
              <CommandItem value="action:play">
                <CommandItemIcon>
                  {playMode ? (
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </CommandItemIcon>
                <span>{playMode ? "Stop Physics Play" : "Play with Physics"}</span>
              </CommandItem>
              <CommandItem value="action:mirror-x">
                <CommandItemIcon>
                  <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                </CommandItemIcon>
                <span>Toggle Mirror X Symmetry</span>
              </CommandItem>
              <CommandItem value="action:radial-4">
                <CommandItemIcon>
                  <Orbit className="h-3.5 w-3.5" aria-hidden="true" />
                </CommandItemIcon>
                <span>Toggle 4× Radial Symmetry</span>
              </CommandItem>
              <CommandItem value="action:recenter">
                <CommandItemIcon>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </CommandItemIcon>
                <span>Recenter Camera</span>
              </CommandItem>
              <CommandItem value="action:studio">
                <CommandItemIcon>
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                </CommandItemIcon>
                <span>Open Studio &amp; More Drawer</span>
              </CommandItem>
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup>
              <CommandGroupLabel className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Execution Mode
              </CommandGroupLabel>
              <CommandItem value="exec:edit">
                <CommandItemIcon>
                  <Pause className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                </CommandItemIcon>
                <span>Edit Mode (Paused Blueprint)</span>
              </CommandItem>
              <CommandItem value="exec:test">
                <CommandItemIcon>
                  <Play className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                </CommandItemIcon>
                <span>Test Run (Snapshot Physics)</span>
              </CommandItem>
              <CommandItem value="exec:live">
                <CommandItemIcon>
                  <Radio className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                </CommandItemIcon>
                <span>Live Sandbox (Build While Running)</span>
              </CommandItem>
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup>
              <CommandGroupLabel className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Starter Chassis
              </CommandGroupLabel>
              {STARTER_CHASSIS.map((chassis) => (
                <CommandItem key={chassis.id} value={`chassis:${chassis.id}`}>
                  <CommandItemIcon>
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                  </CommandItemIcon>
                  <span>Spawn {chassis.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup>
              <CommandGroupLabel className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Shapes
              </CommandGroupLabel>
              {SHAPE_PARTS.map((part) => (
                <CommandItem key={part.kind} value={`shape:${part.kind}`}>
                  <CommandItemIcon>
                    <Box className="h-3.5 w-3.5 text-blue-500" aria-hidden="true" />
                  </CommandItemIcon>
                  <span>Shape: {part.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup>
              <CommandGroupLabel className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Kitbash Stamps
              </CommandGroupLabel>
              {KITBASH_STAMPS.map((stamp) => (
                <CommandItem key={stamp.id} value={`stamp:${stamp.id}`}>
                  <CommandItemIcon>
                    <Stamp className="h-3.5 w-3.5 text-purple-500" aria-hidden="true" />
                  </CommandItemIcon>
                  <span>Stamp: {stamp.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup>
              <CommandGroupLabel className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Lighting
              </CommandGroupLabel>
              {ENVIRONMENT_LIST.map((env) => (
                <CommandItem key={env.id} value={`env:${env.id}`}>
                  <CommandItemIcon>
                    <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  </CommandItemIcon>
                  <span>Lighting: {env.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
};
