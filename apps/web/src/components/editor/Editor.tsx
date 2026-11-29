"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import {
  ChevronDown,
  ChevronLeft,
  FlipHorizontal2,
  FlipVertical2,
  FlaskConical,
  Layers as LayersIcon,
  Orbit,
  Palette,
  Play,
  Redo2,
  RotateCcw,
  Search,
  Square,
  Undo2,
  X,
} from "lucide-react";
import { DEFAULT_WORKSPACE_MODE, type WorkspaceMode } from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

import Users from "@/components/layout/Users";
import { UserDropdown } from "@/components/layout/UserDropdown";
import { BuilderDock } from "@/components/layout/BuilderDock";
import { StudioDrawer } from "@/components/layout/StudioDrawer";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { ContextualPartBar } from "@/components/layout/ContextualPartBar";
import { PartInspector } from "@/components/layout/PartInspector";
import ShareButton from "@/components/shared/ShareButton";
import Scene from "@/components/editor/Scene";
import { PerfHudOverlay } from "@/components/editor/PerfHud";
import { getTool } from "@/components/editor/tools/registry";
import { cn } from "@/lib/utils";
import { DRAW_MODE } from "@/stores/editor/store";
import {
  useActions,
  useConnectionStatus,
  useLocalState,
  useSharedState,
  useStore,
  useUndoStack,
} from "@/stores/editor/useStore";
import { api } from "@/utils/api";

import { EditModal } from "./EditModal";

const LABS_STORAGE_KEY = "blocks:show-experimental-tools";

const Editor = () => {
  const router = useRouter();
  const [studioOpen, setStudioOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const { id, flush } = useStore();
  const {
    mode,
    playMode,
    isPhysicsHost,
    symmetry,
    workplaneY,
    buildDragStyle,
    showExperimentalTools,
  } = useLocalState();
  const { workspaceMode: rawWorkspaceMode } = useSharedState();
  const workspaceMode: WorkspaceMode =
    rawWorkspaceMode ?? DEFAULT_WORKSPACE_MODE;
  const isLabTesting = workspaceMode === "lab" && playMode;
  const {
    togglePlayMode,
    setWorkspaceMode,
    resetPhysics,
    setShowExperimentalTools,
    setShowPerfHud,
    toggleSymmetry,
    setWorkplaneY,
    setMode,
    setBuildDragStyle,
    undo,
    redo,
  } = useActions();
  const { undoStack, redoStack } = useUndoStack();
  const connectionStatus = useConnectionStatus();
  const utils = api.useContext();

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.localStorage.getItem(LABS_STORAGE_KEY) === "1") {
        setShowExperimentalTools(true);
      }
      const params = new URLSearchParams(window.location.search);
      if (params.get("perf") === "1") {
        setShowPerfHud(true);
      }
    } catch {
      // ignore storage/URL errors
    }
  }, [setShowExperimentalTools, setShowPerfHud]);

  const { data: model } = api.model.get.useQuery({ id });

  if (!model) return null;

  const activeTool = getTool(mode);
  const isNonCoreTool = activeTool.tier !== "core";
  const hasActiveAdvancedSettings = Boolean(
    symmetry.x ||
      symmetry.z ||
      symmetry.radial4 ||
      workplaneY > 0 ||
      buildDragStyle !== "sculpt" ||
      isNonCoreTool ||
      showExperimentalTools
  );

  const handleBackClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    await flush();
    await utils.model.getMine.invalidate();
    await router.push("/dashboard");
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-100">
      <Scene />

      {/* Floating Minimal Top Bar */}
      <header className="pointer-events-none absolute inset-x-0 top-3 z-20 flex items-center justify-between gap-2 px-3">
        {/* Top-Left Capsule: Back + Model Name + Live Sync Dot */}
        <div className="pointer-events-auto flex min-w-0 items-center gap-1 rounded-full border border-slate-200/90 bg-white/92 p-1 pr-2.5 shadow-lg backdrop-blur-xl">
          <Link
            href="/dashboard"
            data-testid="back"
            aria-label="Back to dashboard"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100"
            onClick={handleBackClick}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Link>

          <button
            type="button"
            data-testid="model-name"
            onClick={() => setShowModal(true)}
            className="flex min-w-0 max-w-[140px] items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-100 sm:max-w-[220px] sm:text-sm"
          >
            <span className="truncate">{model.name}</span>
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 text-slate-400"
              aria-hidden="true"
            />
          </button>

          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  data-testid="connection-status"
                  tabIndex={0}
                  aria-label={`Sync status: ${connectionStatus}`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                />
              }
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  connectionStatus === "connected"
                    ? "bg-emerald-500"
                    : connectionStatus === "connecting"
                      ? "animate-pulse bg-amber-400"
                      : "bg-rose-500"
                )}
              />
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={8}>
              {connectionStatus === "connected"
                ? "Live sync connected"
                : connectionStatus === "connecting"
                  ? "Connecting to sync server…"
                  : "Offline"}
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Top-Center Capsule: Explicit Creator Workspace Switcher (Sculpt | Lab) */}
        <div
          role="group"
          aria-label="Workspace mode"
          className="pointer-events-auto hidden items-center gap-0.5 rounded-full border border-slate-200/90 bg-white/92 p-1 shadow-lg backdrop-blur-xl md:flex"
        >
          {(
            [
              {
                id: "sculpt",
                label: "Sculpt",
                tip: "Art Studio — static 3D sculpting, layers, paint & custom stamps",
                Icon: Palette,
              },
              {
                id: "lab",
                label: "Lab",
                tip: "Contraption Lab — build blueprints & wires, press Test to run synced physics",
                Icon: FlaskConical,
              },
            ] as const
          ).map(({ id: modeId, label, tip, Icon }) => {
            const active = workspaceMode === modeId;
            return (
              <Tooltip key={modeId}>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      data-testid={`workspace-mode-${modeId}`}
                      aria-pressed={active}
                      onClick={() => setWorkspaceMode(modeId)}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-all",
                        active
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      )}
                    />
                  }
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  {tip}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>

        {/* Top-Right Capsule: Undo/Redo + Mode Action + Collab */}
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/92 p-1 shadow-lg backdrop-blur-xl">
          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label="Undo"
                    disabled={!undoStack.length}
                    onClick={undo}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                  />
                }
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={8}>
                Undo (⌘Z)
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label="Redo"
                    disabled={!redoStack.length}
                    onClick={redo}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                  />
                }
              >
                <Redo2 className="h-4 w-4" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={8}>
                Redo (⌘⇧Z)
              </TooltipContent>
            </Tooltip>
          </div>

          <Button
            aria-label="Open quick command palette"
            onClick={() => setCommandOpen(true)}
            className="hidden h-8 items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 md:inline-flex"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Search</span>
            <kbd className="rounded bg-white px-1 py-0.5 text-[10px] font-semibold text-slate-400 shadow-xs">
              ⌘K
            </kbd>
          </Button>

          {workspaceMode === "lab" && (
            <div className="flex items-center gap-1">
              <Button
                data-testid="play-toggle"
                aria-label={
                  playMode ? "Stop test and return to blueprint" : "Run live physics test"
                }
                onClick={togglePlayMode}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border-none px-3.5 text-xs font-bold text-white shadow-sm transition-all active:scale-95",
                  playMode
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                )}
              >
                {playMode ? (
                  <>
                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>Edit</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Test</span>
                  </>
                )}
              </Button>

              {playMode && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        aria-label="Restart test from blueprint"
                        onClick={() => resetPhysics()}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      />
                    }
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={8}>
                    Restart test run
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          )}

          <div className="hidden items-center gap-2 pl-1 sm:flex">
            <Users />
            <ShareButton />
            <UserDropdown />
          </div>
        </div>
      </header>

      {/* Active Modifier Pills (only visible when non-default modifiers are on) */}
      {!playMode &&
        (symmetry.x ||
          symmetry.z ||
          symmetry.radial4 ||
          workplaneY > 0 ||
          buildDragStyle !== "sculpt" ||
          isNonCoreTool) && (
          <div className="pointer-events-none absolute left-1/2 top-16 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5">
            {isNonCoreTool && (
              <Button
                aria-label={`Exit ${activeTool.label} tool`}
                onClick={() => setMode(DRAW_MODE)}
                className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full border border-blue-200 bg-white/92 px-2.5 text-[11px] font-semibold text-blue-700 shadow-sm backdrop-blur-md hover:bg-blue-50"
              >
                <span>{activeTool.label}</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </Button>
            )}
            {buildDragStyle !== "sculpt" && (
              <Button
                aria-label="Reset drag style to Sculpt"
                onClick={() => setBuildDragStyle("sculpt")}
                className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full border border-slate-200 bg-white/92 px-2.5 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur-md hover:bg-slate-50"
              >
                <LayersIcon className="h-3 w-3 text-blue-600" aria-hidden="true" />
                <span>{buildDragStyle === "brush" ? "2D Slice" : "Box Fill"}</span>
                <X className="h-3 w-3 text-slate-400" aria-hidden="true" />
              </Button>
            )}
            {symmetry.x && (
              <Button
                aria-label="Disable Mirror X"
                onClick={() => toggleSymmetry("x")}
                className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full border border-blue-200 bg-white/92 px-2.5 text-[11px] font-semibold text-blue-700 shadow-sm backdrop-blur-md hover:bg-blue-50"
              >
                <FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
                <span>Mirror X</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </Button>
            )}
            {symmetry.z && (
              <Button
                aria-label="Disable Mirror Z"
                onClick={() => toggleSymmetry("z")}
                className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full border border-pink-200 bg-white/92 px-2.5 text-[11px] font-semibold text-pink-700 shadow-sm backdrop-blur-md hover:bg-pink-50"
              >
                <FlipVertical2 className="h-3 w-3" aria-hidden="true" />
                <span>Mirror Z</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </Button>
            )}
            {symmetry.radial4 && (
              <Button
                aria-label="Disable 4x Radial Symmetry"
                onClick={() => toggleSymmetry("radial4")}
                className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full border border-indigo-200 bg-white/92 px-2.5 text-[11px] font-semibold text-indigo-700 shadow-sm backdrop-blur-md hover:bg-indigo-50"
              >
                <Orbit className="h-3 w-3" aria-hidden="true" />
                <span>4× Radial</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </Button>
            )}
            {workplaneY > 0 && (
              <Button
                aria-label="Reset workplane to ground"
                onClick={() => setWorkplaneY(0)}
                className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full border border-amber-200 bg-white/92 px-2.5 text-[11px] font-semibold text-amber-800 shadow-sm backdrop-blur-md hover:bg-amber-50"
              >
                <span className="tabular-nums">Floor Y:{workplaneY}</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}

      {/* Floating Per-Object Inspector (hidden during Lab Test run) */}
      {!isLabTesting && <PartInspector />}

      {/* Contextual Action Bar when 1+ parts are selected */}
      {!isLabTesting && <ContextualPartBar />}

      {/* Unified Tactile Bottom Dock (or focused Lab Test Bar during Test runs) */}
      {isLabTesting ? (
        <div
          data-testid="lab-test-bar"
          className="pointer-events-auto fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-emerald-200/90 bg-white/95 px-3 py-2 shadow-2xl backdrop-blur-xl"
        >
          <span className="flex items-center gap-1.5 pl-1 text-xs font-bold text-emerald-700">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            <span>
              Testing Live · {isPhysicsHost ? "Host" : "Synced"}
            </span>
          </span>
          <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
            Click switches, spawners, or launchers to trigger
          </span>
          <Button
            aria-label="Restart test run"
            onClick={() => resetPhysics()}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Restart</span>
          </Button>
          <Button
            aria-label="Back to blueprint edit"
            onClick={togglePlayMode}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border-none bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Back to Blueprint</span>
          </Button>
        </div>
      ) : (
        <BuilderDock
          onOpenStudio={() => setStudioOpen(true)}
          hasActiveAdvancedSettings={hasActiveAdvancedSettings}
        />
      )}

      {/* Slide-in Studio & Advanced Drawer */}
      <StudioDrawer open={studioOpen} onOpenChange={setStudioOpen} />

      {/* ⌘K Command Palette */}
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        onOpenStudio={() => setStudioOpen(true)}
      />

      {/* Toggleable Live Perf HUD (?perf=1 or Shift+P) */}
      <PerfHudOverlay />

      <EditModal
        showModal={showModal}
        setShowModal={setShowModal}
        id={model.id}
        name={model.name || ""}
        onClose={() => {
          setShowModal(false);
        }}
      />
    </div>
  );
};

export default Editor;
