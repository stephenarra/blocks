"use client";

import { useEffect } from "react";
import {
  Box,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import { listPartDefinitions } from "@blocks/core";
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
import { DRAW_MODE } from "@/stores/editor/store";
import { useActions, useLocalState } from "@/stores/editor/useStore";
import { STUDIO_SHAPE_KINDS } from "./studioCatalog";

const SHAPE_PARTS = listPartDefinitions("shape").filter((part) =>
  (STUDIO_SHAPE_KINDS as readonly string[]).includes(part.kind)
);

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
    recenterCamera,
    togglePlayMode,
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
    } else if (value === "action:play") {
      togglePlayMode();
    } else if (value === "action:recenter") {
      recenterCamera();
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
              aria-label="Search shapes and actions"
              placeholder="Jump to a shape or action…"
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
                <span>Open Studio Drawer</span>
              </CommandItem>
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
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
};
