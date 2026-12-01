"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { type Model } from "database";
import {
  Bot,
  ChevronLeft,
  CircleDot,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import Scene from "@/components/editor/Scene";
import { BuilderDock } from "@/components/layout/BuilderDock";
import { ContextualPartBar } from "@/components/layout/ContextualPartBar";
import { PartInspector } from "@/components/layout/PartInspector";
import { StudioDrawer } from "@/components/layout/StudioDrawer";
import { cn } from "@/lib/utils";
import {
  StoreProvider,
  useActions,
  useLocalState,
  useUndoStack,
} from "@/stores/editor/useStore";

const createStarterSandboxModel = (): Model => {
  const scene = createDefaultSceneState();
  // Seed a playful mini marble ramp + bumper so the live world immediately has structure to build onto
  scene.parts = {
    ramp_base_1: createDefaultPart({
      kind: "cube",
      position: [0, 0, -2],
      color: "#64748B",
      material: "matte",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    ramp_base_2: createDefaultPart({
      kind: "cube",
      position: [0, 1, -2],
      color: "#64748B",
      material: "matte",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    ramp_slope: createDefaultPart({
      kind: "wedge",
      position: [0, 2, -2],
      rotation: [0, 2, 0],
      color: "#F59E0B",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    ramp_mid: createDefaultPart({
      kind: "wedge",
      position: [0, 0, -1],
      rotation: [0, 2, 0],
      color: "#F59E0B",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    bumper_l: createDefaultPart({
      kind: "bumper",
      position: [-2, 0, 2],
      color: "#EC4899",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    bumper_r: createDefaultPart({
      kind: "bumper",
      position: [2, 0, 2],
      color: "#EC4899",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
  };

  return {
    id: `sandbox-local-${Date.now()}`,
    name: "Live Sandbox",
    data: encodeSceneState(scene),
    published: false,
    authorId: "local-sandbox",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
};

const SandboxInner: React.FC = () => {
  const [studioOpen, setStudioOpen] = useState(false);
  const { executionMode, symmetry, workplaneY, buildDragStyle } =
    useLocalState();
  const {
    setExecutionMode,
    resetPhysics,
    triggerLiveDrop,
    undo,
    redo,
  } = useActions();
  const { undoStack, redoStack } = useUndoStack();

  // Live Sandbox starts with physics running immediately!
  useEffect(() => {
    setExecutionMode("live", { broadcast: false });
  }, [setExecutionMode]);

  const isRunning = executionMode === "live";
  const hasActiveAdvancedSettings = Boolean(
    symmetry.x ||
      symmetry.z ||
      symmetry.radial4 ||
      workplaneY > 0 ||
      buildDragStyle !== "sculpt"
  );

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-slate-100">
      <Scene />

      {/* Floating Top Bar: Back + Live Status + Pause/Play + Live Spawners */}
      <header className="pointer-events-none absolute inset-x-0 top-3 z-20 flex items-center justify-between gap-2 px-3">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/92 p-1 pr-3 shadow-lg backdrop-blur-xl">
          <Link
            href="/"
            aria-label="Back to home"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              isRunning ? "animate-pulse bg-amber-500" : "bg-slate-400"
            )}
          />
          <span className="text-xs font-bold text-slate-900 sm:text-sm">
            Live Sandbox
          </span>
        </div>

        {/* Center: Live Physics Transport + 1-Tap Spawners */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/92 p-1 shadow-lg backdrop-blur-xl">
          <Button
            aria-label={isRunning ? "Pause physics" : "Resume live physics"}
            onClick={() =>
              setExecutionMode(isRunning ? "edit" : "live", {
                broadcast: false,
              })
            }
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border-none px-3.5 text-xs font-bold shadow-xs transition-all",
              isRunning
                ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                : "bg-slate-900 text-white hover:bg-slate-800"
            )}
          >
            {isRunning ? (
              <>
                <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Resume</span>
              </>
            )}
          </Button>

          {isRunning && (
            <>
              <Button
                aria-label="Drop a rolling marble"
                onClick={() => triggerLiveDrop("sphere")}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <CircleDot className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                <span className="hidden sm:inline">Marble</span>
              </Button>
              <Button
                aria-label="Spawn a patrol bot"
                onClick={() => triggerLiveDrop("patrol_bot")}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Bot className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span className="hidden sm:inline">Bot</span>
              </Button>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-label="Reset live physics"
                      onClick={() => resetPhysics({ broadcast: false })}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                    />
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  Reset physics positions
                </TooltipContent>
              </Tooltip>
            </>
          )}
        </div>

        {/* Top-Right: Undo / Redo */}
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-slate-200/90 bg-white/92 p-1 shadow-lg backdrop-blur-xl">
          <Button
            aria-label="Undo"
            disabled={!undoStack.length}
            onClick={undo}
            className="flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100 disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            aria-label="Redo"
            disabled={!redoStack.length}
            onClick={redo}
            className="flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100 disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <PartInspector />
      <ContextualPartBar />
      <BuilderDock
        onOpenStudio={() => setStudioOpen(true)}
        hasActiveAdvancedSettings={hasActiveAdvancedSettings}
      />
      <StudioDrawer open={studioOpen} onOpenChange={setStudioOpen} />
    </div>
  );
};

export const SandboxWorkspace: React.FC = () => {
  const model = useMemo(() => createStarterSandboxModel(), []);
  return (
    <StoreProvider model={model}>
      <SandboxInner />
    </StoreProvider>
  );
};
