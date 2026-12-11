import { useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Grid,
  Lock,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Sunrise,
  Unlock,
  Waves,
  Volume2,
  VolumeX,
} from "lucide-react";
import { WORLD_PRESET_LIST } from "@blocks/core";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { cn } from "@/lib/utils";
import {
  useActions,
  useLocalState,
  useSharedState,
} from "@/stores/editor/useStore";
import {
  ENVIRONMENT_LIST,
  type EnvironmentPresetId,
} from "@/components/editor/environments";

const ENV_ICONS: Record<EnvironmentPresetId, typeof Sun> = {
  diorama: Sunrise,
  harbor: Waves,
  studio: Sun,
  toybox: Sparkles,
  night: Moon,
};

export const TurntableControl = () => {
  const {
    orbitCameraYaw,
    recenterCamera,
    setTurntableMode,
    toggleSound,
    setEnvironment,
    setWorldBounds,
    stepWorkplaneY,
    setWorkplaneY,
  } = useActions();
  const { turntableMode, soundEnabled, environment, workplaneY, playMode } =
    useLocalState();
  const { bounds } = useSharedState();
  const lastX = useRef<number | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    lastX.current = e.clientX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lastX.current === null) return;
    const dx = e.clientX - lastX.current;
    lastX.current = e.clientX;
    if (dx !== 0) {
      orbitCameraYaw(-dx * 0.012);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    lastX.current = null;
  };

  const cycleEnvironment = () => {
    const idx = ENVIRONMENT_LIST.findIndex((e) => e.id === environment);
    const next = ENVIRONMENT_LIST[(idx + 1) % ENVIRONMENT_LIST.length]!;
    setEnvironment(next.id);
  };

  const EnvIcon = ENV_ICONS[environment] ?? Sun;
  const activeEnvLabel =
    ENVIRONMENT_LIST.find((e) => e.id === environment)?.label ?? "Studio";

  const activePresetId =
    bounds === null
      ? "unbounded"
      : bounds.max[0] <= 8
        ? "workshop"
        : "diorama";

  return (
    <div
      data-testid="turntable-control"
      className="pointer-events-auto flex items-center gap-1 rounded-full border border-gray-200/80 bg-white/90 px-2 py-1 shadow-md backdrop-blur"
    >
      <button
        type="button"
        onClick={recenterCamera}
        title="Recenter camera"
        aria-label="Recenter camera"
        className="flex h-7 w-7 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-100 active:scale-95"
      >
        <RotateCcw className="h-3.5 w-3.5" />
      </button>

      <div
        role="slider"
        aria-label="Spin turntable"
        aria-valuemin={-180}
        aria-valuemax={180}
        aria-valuenow={0}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") orbitCameraYaw(0.25);
          if (e.key === "ArrowRight") orbitCameraYaw(-0.25);
        }}
        className="flex h-7 w-24 cursor-grab select-none items-center justify-center gap-1 rounded-full bg-gray-100 px-2 text-[11px] font-medium text-gray-600 touch-none active:cursor-grabbing sm:w-32"
      >
        <Compass className="h-3.5 w-3.5 shrink-0 text-blue-500" />
        <span className="truncate">Spin</span>
      </div>

      <button
        type="button"
        onClick={() => setTurntableMode(!turntableMode)}
        title={
          turntableMode
            ? "Horizon locked (Turntable mode)"
            : "Free 3D orbit (unlocked)"
        }
        aria-label={
          turntableMode ? "Unlock free 3D orbit" : "Lock turntable horizon"
        }
        className={cn(
          "flex h-7 w-7 items-center justify-center rounded-full transition-colors active:scale-95",
          turntableMode
            ? "bg-blue-50 text-blue-600 hover:bg-blue-100"
            : "text-gray-500 hover:bg-gray-100"
        )}
      >
        {turntableMode ? (
          <Lock className="h-3.5 w-3.5" />
        ) : (
          <Unlock className="h-3.5 w-3.5" />
        )}
      </button>

      {/* Workplane Elevation Stepper (Intentional Depth Slice: [ / ] or Alt+Click) */}
      {!playMode && (
        <div
          data-testid="workplane-stepper"
          title="Workplane elevation ([ / ] keys or Alt+Click any block)"
          className={cn(
            "flex h-7 items-center rounded-full border px-1 text-[11px] font-semibold transition-colors",
            workplaneY > 0
              ? "border-blue-300 bg-blue-50 text-blue-700"
              : "border-gray-200/80 bg-gray-50 text-gray-600"
          )}
        >
          <button
            type="button"
            disabled={workplaneY <= 0}
            onClick={() => stepWorkplaneY(-1)}
            aria-label="Lower workplane"
            className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-black/5 disabled:opacity-35"
          >
            <ChevronDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setWorkplaneY(0)}
            title={
              workplaneY > 0
                ? "Click to reset workplane to ground (Y=0)"
                : "Workplane at ground level (Y=0)"
            }
            className="px-1 tabular-nums"
          >
            Y:{workplaneY}
          </button>
          <button
            type="button"
            onClick={() => stepWorkplaneY(1)}
            aria-label="Raise workplane"
            className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-black/5"
          >
            <ChevronUp className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* 1-click Environment Preset Switcher */}
      <button
        type="button"
        onClick={cycleEnvironment}
        title={`Environment: ${activeEnvLabel} (click to switch)`}
        aria-label={`Switch environment (${activeEnvLabel})`}
        className={cn(
          "flex h-7 w-7 items-center justify-center rounded-full transition-colors active:scale-95",
          environment === "night"
            ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
            : environment === "toybox"
              ? "bg-sky-100 text-sky-700 hover:bg-sky-200"
              : "text-gray-600 hover:bg-gray-100"
        )}
      >
        <EnvIcon className="h-3.5 w-3.5" />
      </button>

      {/* Canvas Bounds Preset Popover */}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title="Canvas bounds"
            aria-label="Canvas bounds"
            className="flex h-7 w-7 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-100 active:scale-95"
          >
            <Grid className="h-3.5 w-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" className="w-48 p-2">
          <div className="mb-1.5 px-1 text-[11px] font-semibold text-gray-500">
            Canvas Size
          </div>
          <div className="flex flex-col gap-1">
            {WORLD_PRESET_LIST.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setWorldBounds(preset.bounds)}
                className={cn(
                  "rounded-md px-2 py-1.5 text-left text-xs font-medium transition-colors",
                  activePresetId === preset.id
                    ? "bg-blue-500 text-white"
                    : "text-gray-700 hover:bg-gray-100"
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      <button
        type="button"
        onClick={toggleSound}
        title={soundEnabled ? "Mute toybox sounds" : "Enable toybox sounds"}
        aria-label={soundEnabled ? "Mute sounds" : "Unmute sounds"}
        className={cn(
          "flex h-7 w-7 items-center justify-center rounded-full transition-colors active:scale-95",
          soundEnabled
            ? "text-gray-600 hover:bg-gray-100"
            : "bg-gray-100 text-gray-400 hover:bg-gray-200"
        )}
      >
        {soundEnabled ? (
          <Volume2 className="h-3.5 w-3.5" />
        ) : (
          <VolumeX className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
};
