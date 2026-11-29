import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  ChevronDown,
  ChevronLeft,
  Flame,
  PanelRightClose,
  PanelRightOpen,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
} from "lucide-react";

import Users from "@/components/layout/Users";
import { UserDropdown } from "@/components/layout/UserDropdown";
import CanvasControls from "@/components/layout/CanvasControls";
import Controls from "@/components/layout/UndoControls";
import { ColorPicker } from "@/components/layout/ColorPicker";
import { MaterialPicker } from "@/components/layout/MaterialPicker";
import { PartPicker } from "@/components/layout/PartPicker";
import { StampPicker } from "@/components/layout/StampPicker";
import { ToyboxDock } from "@/components/layout/ToyboxDock";
import { TurntableControl } from "@/components/layout/TurntableControl";
import { ContextualPartBar } from "@/components/layout/ContextualPartBar";
import { PartyRushBanner } from "@/components/layout/PartyRushBanner";
import Layers from "@/components/layout/Layers";
import ShareButton from "@/components/shared/ShareButton";
import Scene from "@/components/editor/Scene";
import { PerfHudOverlay } from "@/components/editor/PerfHud";
import { getEditorProfile, listEditorProfiles } from "./profiles";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  useActions,
  useConnectionStatus,
  useLocalState,
  useStore,
} from "@/stores/editor/useStore";
import { api } from "@/utils/api";

import { EditModal } from "./EditModal";

const LABS_STORAGE_KEY = "blocks:show-experimental-tools";

const Editor = () => {
  const router = useRouter();
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const { id, flush } = useStore();
  const { uiMode, playMode } = useLocalState();
  const {
    setUiMode,
    togglePlayMode,
    setShowExperimentalTools,
    setShowPerfHud,
  } = useActions();
  const connectionStatus = useConnectionStatus();
  const utils = api.useContext();

  // Default to Toybox mode on phone/tablet viewports & collapse Studio inspector on narrower laptops
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (window.innerWidth < 1024) {
        setUiMode("toybox");
        setInspectorOpen(false);
      } else if (window.innerWidth < 1280) {
        setInspectorOpen(false);
      }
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
    }
  }, [setUiMode, setShowExperimentalTools, setShowPerfHud]);

  const { data: model } = api.model.get.useQuery({ id });

  if (!model) return null;

  const profile = getEditorProfile(uiMode);
  const isStudio = profile.chrome === "studio";
  const isParty = profile.chrome === "party";
  const profiles = listEditorProfiles();

  const handleBackClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    await flush();
    await utils.model.getMine.invalidate();
    await router.push("/dashboard");
  };

  return (
    <>
      <div className="relative flex h-full w-full flex-col overflow-hidden">
        {/* Header */}
        <div className="z-20 flex h-12 shrink-0 items-center justify-between border-b border-gray-200/80 bg-white/95 px-3 backdrop-blur sm:px-4">
          <div className="flex min-w-0 items-center">
            <Link
              href="/dashboard"
              data-testid="back"
              className="mr-2 rounded-lg bg-gray-100 p-1.5 hover:bg-gray-200 sm:mr-3"
              onClick={handleBackClick}
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div
              data-testid="model-name"
              className="flex cursor-pointer items-center truncate rounded-lg px-2 py-1 text-sm font-medium hover:bg-gray-100"
              onClick={() => {
                setShowModal(true);
              }}
            >
              <div className="truncate">{model.name}</div>
              <ChevronDown className="ml-1 h-4 w-4 shrink-0 text-gray-500" />
            </div>
            <div
              data-testid="connection-status"
              className="ml-2 hidden items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600 sm:flex"
              title={`Sync server: ${connectionStatus}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === "connected"
                    ? "bg-emerald-500"
                    : connectionStatus === "connecting"
                      ? "animate-pulse bg-amber-400"
                      : "bg-red-500"
                }`}
              />
              <span>
                {connectionStatus === "connected"
                  ? "Connected"
                  : connectionStatus === "connecting"
                    ? "Connecting"
                    : "Offline"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Play <-> Edit Simulation Toggle */}
            <button
              type="button"
              data-testid="play-toggle"
              onClick={togglePlayMode}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all active:scale-95",
                playMode
                  ? "bg-rose-500 hover:bg-rose-600"
                  : "bg-emerald-500 hover:bg-emerald-600"
              )}
            >
              {playMode ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Play</span>
                </>
              )}
            </button>

            {/* Party <-> Toybox <-> Studio Editor Profile Switcher */}
            <div
              data-testid="ui-mode-toggle"
              className="flex items-center rounded-full bg-gray-100 p-0.5 text-xs font-medium"
            >
              {profiles.map((p) => {
                const active = uiMode === p.id;
                const Icon =
                  p.id === "party"
                    ? Flame
                    : p.id === "toybox"
                      ? Sparkles
                      : SlidersHorizontal;
                const activeStyle =
                  p.id === "party"
                    ? "bg-orange-500 text-white shadow-sm"
                    : p.id === "toybox"
                      ? "bg-blue-500 text-white shadow-sm"
                      : "bg-gray-900 text-white shadow-sm";
                return (
                  <button
                    key={p.id}
                    type="button"
                    title={p.description}
                    onClick={() => setUiMode(p.id)}
                    className={cn(
                      "flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors",
                      active
                        ? activeStyle
                        : "text-gray-600 hover:text-gray-900"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{p.label}</span>
                  </button>
                );
              })}
            </div>

            {isStudio && !playMode && (
              <button
                type="button"
                data-testid="inspector-toggle"
                onClick={() => setInspectorOpen((prev) => !prev)}
                title={inspectorOpen ? "Hide Inspector" : "Show Inspector"}
                className={cn(
                  "inline-flex items-center justify-center rounded-lg p-1.5 transition-colors",
                  inspectorOpen
                    ? "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                )}
              >
                <span className="sr-only">Toggle studio inspector</span>
                {inspectorOpen ? (
                  <PanelRightClose className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            <div className="hidden items-center gap-3 sm:flex">
              <Users />
              <ShareButton />
              <UserDropdown />
            </div>
          </div>
        </div>

        {/* Full-Bleed 3D Viewport + Floating Glassmorphic HUD */}
        <div className="relative flex-1 overflow-hidden">
          <Scene />

          {/* Party Rush Prompt + 60s Sprint Timer + Quick-Start Chassis */}
          {isParty && <PartyRushBanner />}

          {/* Floating Studio Tool Dock (Top-Left) */}
          {isStudio && !playMode && (
            <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-2">
              <div className="pointer-events-auto">
                <CanvasControls />
              </div>
              <div className="pointer-events-auto rounded-2xl border border-gray-200/80 bg-white/90 p-0.5 shadow-lg backdrop-blur-md">
                <Controls />
              </div>
            </div>
          )}

          {/* Collapsible Floating Studio Inspector (Right Side) */}
          {isStudio && !playMode && inspectorOpen && (
            <aside
              data-testid="studio-inspector"
              className="absolute right-3 top-3 bottom-16 z-20 w-[280px] overflow-y-auto rounded-2xl border border-gray-200/80 bg-white/90 p-2.5 shadow-xl backdrop-blur-md"
            >
              <div className="flex flex-col gap-2.5">
                <ColorPicker />
                <PartPicker />
                <StampPicker />
                <MaterialPicker />
                <Layers />
              </div>
            </aside>
          )}

          {/* Play Mode Hint Pill */}
          {playMode && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-emerald-600/95 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur">
              Play Mode · Tap any creation to launch it!
            </div>
          )}

          {/* Contextual Action Bar when 1+ parts are selected */}
          <ContextualPartBar />

          {/* Turntable Thumb Ring + Workplane Stepper + Environment Controls */}
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
            <TurntableControl />
          </div>

          {/* Toggleable Live Perf HUD (?perf=1 or Shift+P) */}
          <PerfHudOverlay />
        </div>

        {/* Bottom Toybox/Party Dock */}
        {!isStudio && <ToyboxDock />}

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
    </>
  );
};

export default Editor;
