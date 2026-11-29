import {
  BoxSelect,
  FlaskConical,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  MoreHorizontal,
  Orbit,
  Sparkles,
} from "lucide-react";
import {
  ADVANCED_TOOLS,
  CORE_TOOLS,
  EXPERIMENTAL_TOOLS,
  getTool,
} from "@/components/editor/tools/registry";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { cn } from "@/lib/utils";
import { useActions, useLocalState } from "@/stores/editor/useStore";
import Control from "../shared/Control";

const SELECTED_CLASSES = "bg-blue-500 text-white";
const LABS_STORAGE_KEY = "blocks:show-experimental-tools";

const CanvasControls = () => {
  const {
    setMode,
    toggleSymmetry,
    setBuildDragStyle,
    setShowExperimentalTools,
  } = useActions();
  const { mode, symmetry, buildDragStyle, showExperimentalTools } =
    useLocalState();

  const activeTool = getTool(mode);
  const isAdvancedOrExperimentalActive = activeTool.tier !== "core";
  const hasAnySymmetry = Boolean(
    symmetry.x || symmetry.z || symmetry.radial4
  );

  const handleToggleLabs = () => {
    const next = !showExperimentalTools;
    setShowExperimentalTools(next);
    try {
      window.localStorage.setItem(LABS_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      data-testid="studio-tool-bar"
      className="flex items-center gap-0.5 rounded-2xl border border-gray-200/80 bg-white/90 p-1 shadow-lg backdrop-blur-md"
    >
      {/* Core 4 Tools: Build, Paint, Erase, Stamp */}
      {CORE_TOOLS.map((tool) => (
        <Control
          key={tool.id}
          className={mode === tool.id && SELECTED_CLASSES}
          onClick={() => {
            setMode(tool.id);
          }}
          Icon={tool.icon}
          label={tool.label}
          shortcut={tool.shortcut}
        />
      ))}

      {/* Inline Sculpt (Potter's Wheel) vs 2D Slice vs Box Drag Style */}
      {activeTool.supportsStroke && (
        <>
          <div className="mx-1 h-5 w-px bg-gray-200" />
          <div
            data-testid="drag-style-toggle"
            className="flex items-center rounded-lg bg-gray-100 p-0.5 text-[11px] font-semibold"
          >
            <button
              type="button"
              onClick={() => setBuildDragStyle("sculpt")}
              title="Sculpt (Potter's Wheel): tap to place, drag a face to Push/Pull extrude, right-click to carve, drag ground or sky to spin"
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 transition-colors",
                buildDragStyle === "sculpt"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "text-gray-500 hover:text-gray-800"
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sculpt</span>
            </button>
            <button
              type="button"
              onClick={() => setBuildDragStyle("brush")}
              title="2D Slice Brush: left-drag paints continuously on one plane, right-drag spins"
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 transition-colors",
                buildDragStyle === "brush"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "text-gray-500 hover:text-gray-800"
              )}
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">2D Slice</span>
            </button>
            <button
              type="button"
              onClick={() => setBuildDragStyle("box")}
              title="Box Fill: left-drag pulls a 3D volume, right-drag spins"
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 transition-colors",
                buildDragStyle === "box"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "text-gray-500 hover:text-gray-800"
              )}
            >
              <BoxSelect className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Box</span>
            </button>
          </div>
        </>
      )}

      <div className="mx-1 h-5 w-px bg-gray-200" />

      {/* Advanced Tools, Symmetry & Labs (Experimental) Popover */}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="more-tools-trigger"
            title="Advanced tools, symmetry & experimental labs"
            className={cn(
              "flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors",
              isAdvancedOrExperimentalActive || hasAnySymmetry
                ? "bg-blue-50 text-blue-600 hover:bg-blue-100"
                : "text-gray-600 hover:bg-gray-100"
            )}
          >
            <MoreHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">
              {isAdvancedOrExperimentalActive ? activeTool.label : "More"}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={8}
          className="w-60 rounded-xl border border-gray-200/80 bg-white/95 p-3 shadow-xl backdrop-blur-md"
        >
          {/* Advanced Tools */}
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            Advanced Tools
          </div>
          <div className="mb-3 grid grid-cols-1 gap-1">
            {ADVANCED_TOOLS.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setMode(tool.id)}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                    mode === tool.id
                      ? "bg-blue-500 text-white"
                      : "text-gray-700 hover:bg-gray-100"
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5" />
                    {tool.label}
                  </span>
                  <kbd
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                      mode === tool.id
                        ? "bg-blue-400/60 text-white"
                        : "bg-gray-100 text-gray-500"
                    )}
                  >
                    {tool.shortcut}
                  </kbd>
                </button>
              );
            })}
          </div>

          {/* Symmetry */}
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            Symmetry
          </div>
          <div className="mb-3 grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => toggleSymmetry("x")}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors",
                symmetry.x
                  ? "border-blue-500 bg-blue-50 text-blue-600"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50"
              )}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>Mirror X</span>
            </button>
            <button
              type="button"
              onClick={() => toggleSymmetry("z")}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors",
                symmetry.z
                  ? "border-pink-500 bg-pink-50 text-pink-600"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50"
              )}
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              <span>Mirror Z</span>
            </button>
            <button
              type="button"
              onClick={() => toggleSymmetry("radial4")}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors",
                symmetry.radial4
                  ? "border-indigo-500 bg-indigo-50 text-indigo-600"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50"
              )}
            >
              <Orbit className="h-3.5 w-3.5" />
              <span>4× Radial</span>
            </button>
          </div>

          {/* Experimental / Labs Section */}
          <div className="border-t border-gray-100 pt-2.5">
            <button
              type="button"
              data-testid="labs-toggle"
              onClick={handleToggleLabs}
              className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50"
            >
              <span className="flex items-center gap-1.5">
                <FlaskConical className="h-3.5 w-3.5 text-amber-500" />
                <span>Experimental Labs</span>
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                  showExperimentalTools
                    ? "bg-amber-100 text-amber-700"
                    : "bg-gray-100 text-gray-400"
                )}
              >
                {showExperimentalTools ? "On" : "Off"}
              </span>
            </button>

            {showExperimentalTools && (
              <div className="mt-2 grid grid-cols-1 gap-1">
                {EXPERIMENTAL_TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => setMode(tool.id)}
                      className={cn(
                        "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                        mode === tool.id
                          ? "bg-amber-500 text-white"
                          : "bg-amber-50/60 text-amber-900 hover:bg-amber-100/80"
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="h-3.5 w-3.5" />
                        {tool.label}
                      </span>
                      <kbd
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                          mode === tool.id
                            ? "bg-amber-400/70 text-white"
                            : "bg-amber-100 text-amber-700"
                        )}
                      >
                        {tool.shortcut}
                      </kbd>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
};

export default CanvasControls;
