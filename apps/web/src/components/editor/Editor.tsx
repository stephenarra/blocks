import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  ChevronDown,
  ChevronLeft,
  Menu,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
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
import Layers from "@/components/layout/Layers";
import ShareButton from "@/components/shared/ShareButton";
import Scene from "@/components/editor/Scene";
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

const Editor = () => {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const { id, flush } = useStore();
  const { uiMode, playMode } = useLocalState();
  const { setUiMode, togglePlayMode } = useActions();
  const connectionStatus = useConnectionStatus();
  const utils = api.useContext();

  // Default to Toybox mode on phone/tablet viewports for kid-friendly touch ergonomics
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setUiMode("toybox");
    }
  }, [setUiMode]);

  const { data: model } = api.model.get.useQuery({ id });

  if (!model) return null;

  const isToybox = uiMode === "toybox";

  const handleBackClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    await flush();
    await utils.model.getMine.invalidate();
    await router.push("/dashboard");
  };

  return (
    <>
      <div className="relative flex h-full w-full flex-col">
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 px-3 sm:px-4">
          <div className="flex min-w-0 items-center">
            <Link
              href="/dashboard"
              data-testid="back"
              className="mr-2 rounded bg-gray-100 p-2 sm:mr-4"
              onClick={handleBackClick}
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div
              data-testid="model-name"
              className="flex cursor-pointer items-center truncate rounded px-2 py-1 hover:bg-gray-100"
              onClick={() => {
                setShowModal(true);
              }}
            >
              <div className="truncate">{model.name}</div>
              <ChevronDown className="ml-1 h-4 w-4 shrink-0 text-gray-500" />
            </div>
            <div
              data-testid="connection-status"
              className="ml-2 hidden items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 sm:flex"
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

          <div className="flex items-center gap-2 sm:gap-4">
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

            {/* Toybox <-> Studio progressive disclosure toggle */}
            <div
              data-testid="ui-mode-toggle"
              className="flex items-center rounded-full bg-gray-100 p-0.5 text-xs font-medium"
            >
              <button
                type="button"
                onClick={() => setUiMode("toybox")}
                className={cn(
                  "flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors",
                  isToybox
                    ? "bg-blue-500 text-white shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Toybox</span>
              </button>
              <button
                type="button"
                onClick={() => setUiMode("studio")}
                className={cn(
                  "flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors",
                  !isToybox
                    ? "bg-gray-900 text-white shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Studio</span>
              </button>
            </div>

            {!isToybox && (
              <button
                type="button"
                className="inline-flex items-center justify-center rounded-md p-1.5 text-gray-700 hover:bg-gray-100 lg:hidden"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              >
                <span className="sr-only">Toggle studio panel</span>
                {mobileMenuOpen ? (
                  <X className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Menu className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            )}

            <div className="hidden items-center gap-4 sm:flex">
              <Users />
              <ShareButton />
              <UserDropdown />
            </div>
          </div>
        </div>

        <div className="relative flex flex-1 overflow-hidden">
          {/* Floating Undo Controls (Studio Mode) */}
          {!isToybox && (
            <div className="absolute right-2 top-2 z-10 rounded bg-white shadow">
              <Controls />
            </div>
          )}

          {/* Desktop Studio Sidebar */}
          {!isToybox && (
            <div className="hidden w-[295px] shrink-0 overflow-auto border-r border-gray-200 lg:block">
              <div className="flex flex-col gap-2 p-2">
                <ColorPicker />
                <PartPicker />
                <StampPicker />
                <MaterialPicker />
                <Layers />
              </div>
            </div>
          )}

          {/* Mobile Studio Drawer */}
          {!isToybox && mobileMenuOpen && (
            <div className="absolute top-0 bottom-0 left-0 z-20 w-80 overflow-y-auto bg-white shadow-xl lg:hidden">
              <div className="flex flex-col gap-2 p-2">
                <ColorPicker />
                <PartPicker />
                <StampPicker />
                <MaterialPicker />
                <Layers />
              </div>
            </div>
          )}

          {/* Main 3D Canvas */}
          <div className="relative flex-1">
            <Scene />

            {/* Studio Tool Bar */}
            {!isToybox && !playMode && (
              <div className="absolute left-2 top-2 z-10 max-w-[calc(100%-1rem)] overflow-x-auto rounded bg-white p-1 shadow">
                <CanvasControls />
              </div>
            )}

            {/* Play Mode Hint Pill */}
            {playMode && (
              <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-emerald-600/95 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur">
                Play Mode · Tap any creation to launch it!
              </div>
            )}

            {/* Turntable Thumb Ring + Recenter */}
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
              <TurntableControl />
            </div>
          </div>
        </div>

        {/* Bottom Toybox Dock (always visible in Toybox Mode on both mobile & desktop) */}
        {isToybox && <ToyboxDock />}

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
