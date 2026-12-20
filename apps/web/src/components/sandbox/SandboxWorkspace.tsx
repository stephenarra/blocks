"use client";

import * as Y from "yjs";
import React, { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { type Model } from "database";
import {
  Bot,
  CircleDot,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import {
  createStarterSandboxScene,
  getPartySandboxRoomId,
  LIVE_SANDBOX_NAME,
  encodeSceneState,
  encodeYDoc,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import Scene from "@/components/editor/Scene";
import { BuilderDock } from "@/components/layout/BuilderDock";
import { PartInspector } from "@/components/layout/PartInspector";
import { StudioDrawer } from "@/components/layout/StudioDrawer";
import { cn } from "@/lib/utils";
import {
  StoreProvider,
  useActions,
  useLocalState,
  useStore,
  useUndoStack,
} from "@/stores/editor/useStore";

const SandboxInner = ({ partyBar }: { partyBar: React.ReactNode }) => {
  const { data: session } = useSession();
  const [studioOpen, setStudioOpen] = useState(false);
  const { executionMode, symmetry, workplaneY, buildDragStyle } =
    useLocalState();
  const {
    setExecutionMode,
    setUser,
    resetPhysics,
    triggerLiveDrop,
    undo,
    redo,
  } = useActions();
  const { undoStack, redoStack } = useUndoStack();
  const name = session?.user?.name || "Guest";

  useEffect(() => {
    setUser({ name });
  }, [name, setUser]);

  const isRunning = executionMode === "live";
  const hasActiveAdvancedSettings = Boolean(
    symmetry.x ||
      symmetry.z ||
      symmetry.radial4 ||
      workplaneY > 0 ||
      buildDragStyle !== "sculpt"
  );

  return (
    <div data-touch-chrome="" className="relative h-[100dvh] w-screen overflow-hidden bg-slate-100">
      <Scene />

      {/* Floating Top Bar: Party + Live Status + Pause/Play + Live Spawners */}
      <header className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-wrap items-center justify-between gap-2 px-3">
        <div className="pointer-events-auto w-full lg:w-auto">{partyBar}</div>

        {/* Center: Live Physics Transport + 1-Tap Spawners */}
        <div className="bg-white/92 pointer-events-auto flex items-center gap-1 rounded-full border border-slate-200/90 p-1 shadow-lg backdrop-blur-xl">
          <Button
            aria-label={isRunning ? "Pause physics" : "Resume live physics"}
            onClick={() => setExecutionMode(isRunning ? "edit" : "live")}
            className={cn(
              "shadow-xs inline-flex h-8 items-center gap-1.5 rounded-full border-none px-3.5 text-xs font-bold transition-all",
              isRunning
                ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                : "bg-slate-900 text-white hover:bg-slate-800"
            )}
          >
            {isRunning ? (
              <>
                <Pause
                  className="h-3.5 w-3.5 fill-current"
                  aria-hidden="true"
                />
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
                <CircleDot
                  className="h-3.5 w-3.5 text-orange-500"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Marble</span>
              </Button>
              <Button
                aria-label="Spawn a patrol bot"
                onClick={() => triggerLiveDrop("patrol_bot")}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Bot
                  className="h-3.5 w-3.5 text-emerald-600"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Bot</span>
              </Button>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-label="Reset live physics"
                      onClick={() => resetPhysics()}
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
        <div className="bg-white/92 pointer-events-auto flex items-center gap-0.5 rounded-full border border-slate-200/90 p-1 shadow-lg backdrop-blur-xl">
          <Button
            aria-label="Undo"
            disabled={!undoStack.length}
            onClick={undo}
            className="disabled:opacity-35 flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            aria-label="Redo"
            disabled={!redoStack.length}
            onClick={redo}
            className="disabled:opacity-35 flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <PartInspector />
      <BuilderDock
        onOpenStudio={() => setStudioOpen(true)}
        hasActiveAdvancedSettings={hasActiveAdvancedSettings}
      />
      <StudioDrawer open={studioOpen} onOpenChange={setStudioOpen} />
    </div>
  );
};

export function PartySandboxWorkspace({
  code,
  offline,
  partyBar,
}: {
  code: string;
  offline: boolean;
  partyBar: React.ReactNode;
}) {
  const model = useMemo<Model>(() => {
    let data: string;
    if (offline) {
      data = encodeSceneState(createStarterSandboxScene());
    } else {
      const doc = new Y.Doc();
      data = encodeYDoc(doc);
      doc.destroy();
    }

    return {
      id: getPartySandboxRoomId(code),
      name: LIVE_SANDBOX_NAME,
      data,
      published: false,
      authorId: "",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }, [code, offline]);

  return (
    <StoreProvider model={model} sandbox offline={offline}>
      {offline ? (
        <SandboxInner partyBar={partyBar} />
      ) : (
        <PartySandboxSync partyBar={partyBar} />
      )}
    </StoreProvider>
  );
}

function PartySandboxSync({ partyBar }: { partyBar: React.ReactNode }) {
  const { provider } = useStore();
  const [ready, setReady] = useState(provider.synced);

  useEffect(() => {
    const handleSync = (synced: boolean) => {
      if (synced) setReady(true);
    };
    provider.on("sync", handleSync);
    handleSync(provider.synced);
    return () => provider.off("sync", handleSync);
  }, [provider]);

  return ready ? (
    <SandboxInner partyBar={partyBar} />
  ) : (
    <div className="min-h-screen bg-slate-950 p-4 text-white">
      {partyBar}
      <p role="status" className="mt-4 text-sm">
        Connecting to Live Sandbox…
      </p>
    </div>
  );
}
