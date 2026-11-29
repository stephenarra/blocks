import { useState } from "react";
import {
  Box,
  Eraser,
  FlipHorizontal2,
  Paintbrush,
  Pencil,
  Play,
  Redo2,
  RotateCw,
  Square,
  Stamp,
  Undo2,
} from "lucide-react";
import {
  DETAIL_SCALES,
  listPartDefinitions,
  listStampDefinitions,
  type DetailScale,
} from "@blocks/core";
import { getEditorProfile } from "@/components/editor/profiles";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { cn } from "@/lib/utils";
import {
  COLOR_MODE,
  DRAW_MODE,
  ERASE_MODE,
  STAMP_MODE,
} from "@/stores/editor/store";
import {
  useActions,
  useLocalState,
  useUndoStack,
} from "@/stores/editor/useStore";
import { ToyboxPalettePicker } from "./ColorPicker";

const SHAPE_PARTS = listPartDefinitions("shape");
const STAMPS = listStampDefinitions().filter((s) => s.category !== "chassis");
const CHASSIS = listStampDefinitions("chassis");

export const ToyboxDock = () => {
  const {
    setMode,
    setPartKind,
    setStampId,
    placeStamp,
    focusCamera,
    setDetailScale,
    rotatePart,
    toggleSymmetry,
    undo,
    redo,
    togglePlayMode,
  } = useActions();
  const {
    mode,
    color,
    partKind,
    partRotation,
    detailScale,
    activeStampId,
    playMode,
    uiMode,
    symmetry,
  } = useLocalState();
  const profile = getEditorProfile(uiMode);
  const { undoStack, redoStack } = useUndoStack();
  const [shapesOpen, setShapesOpen] = useState(false);
  const [stampsOpen, setStampsOpen] = useState(false);
  const [colorsOpen, setColorsOpen] = useState(false);

  const cycleDetailScale = () => {
    const idx = DETAIL_SCALES.indexOf(detailScale);
    const next = DETAIL_SCALES[(idx + 1) % DETAIL_SCALES.length] as DetailScale;
    setDetailScale(next);
  };
  const scaleLabel =
    detailScale === 1 ? "1×" : detailScale === 0.5 ? "½×" : "¼×";

  const activePartLabel =
    SHAPE_PARTS.find((p) => p.kind === partKind)?.label ?? "Block";
  const activeStampLabel =
    STAMPS.find((s) => s.id === activeStampId)?.label ?? "Stamps";
  const yDegrees = (partRotation[1] ?? 0) * 90;

  return (
    <div
      data-testid="toybox-dock"
      className="flex items-center justify-center gap-1.5 overflow-x-auto border-t border-gray-200 bg-white/95 px-2 py-2 shadow-lg backdrop-blur sm:gap-2"
    >
      {/* Build */}
      <button
        type="button"
        onClick={() => setMode(DRAW_MODE)}
        className={cn(
          "flex h-12 min-w-[54px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-semibold transition-all active:scale-95",
          mode === DRAW_MODE
            ? "bg-blue-500 text-white shadow-sm"
            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
        )}
      >
        <Pencil className="h-4 w-4" />
        <span>Build</span>
      </button>

      {/* Shapes Popover */}
      <Popover open={shapesOpen} onOpenChange={setShapesOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-12 min-w-[58px] flex-col items-center justify-center rounded-xl bg-gray-100 px-2 text-[11px] font-semibold text-gray-700 transition-all hover:bg-gray-200 active:scale-95"
          >
            <Box className="h-4 w-4 text-blue-600" />
            <span className="max-w-[56px] truncate">{activePartLabel}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" className="w-64 p-3">
          <div className="mb-2 text-xs font-semibold text-gray-700">
            Pick a Shape
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {SHAPE_PARTS.map((part) => (
              <button
                key={part.kind}
                type="button"
                onClick={() => {
                  setPartKind(part.kind);
                  setMode(DRAW_MODE);
                  setShapesOpen(false);
                }}
                className={cn(
                  "rounded-lg border px-2 py-2 text-xs font-semibold transition-colors active:scale-95",
                  partKind === part.kind
                    ? "border-blue-500 bg-blue-500 text-white"
                    : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100"
                )}
              >
                {part.label}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      {/* Stamps Popover */}
      <Popover open={stampsOpen} onOpenChange={setStampsOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-12 min-w-[58px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-semibold transition-all active:scale-95",
              mode === STAMP_MODE
                ? "bg-purple-500 text-white shadow-sm"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            )}
          >
            <Stamp className="h-4 w-4" />
            <span className="max-w-[56px] truncate">
              {mode === STAMP_MODE ? activeStampLabel : "Stamps"}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" className="w-64 space-y-3 p-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold text-indigo-700">
              Starter Chassis (Tap to Spawn)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {CHASSIS.map((chassis) => (
                <button
                  key={chassis.id}
                  type="button"
                  onClick={() => {
                    placeStamp([0, 0, 0], chassis.id);
                    focusCamera([0, 1, 0]);
                    setStampsOpen(false);
                  }}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-2 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 active:scale-95"
                >
                  {chassis.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-gray-700">
              Kitbash Stamps
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {STAMPS.map((stamp) => (
                <button
                  key={stamp.id}
                  type="button"
                  onClick={() => {
                    setStampId(stamp.id);
                    setMode(STAMP_MODE);
                    setStampsOpen(false);
                  }}
                  className={cn(
                    "rounded-lg border px-2 py-2 text-xs font-semibold transition-colors active:scale-95",
                    mode === STAMP_MODE && activeStampId === stamp.id
                      ? "border-purple-500 bg-purple-500 text-white"
                      : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100"
                  )}
                >
                  {stamp.label}
                </button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Detail Scale (Toybox) OR 1-tap Mirror X (Party Rush) */}
      {profile.allowSubGrid ? (
        <button
          type="button"
          onClick={cycleDetailScale}
          title="Detail scale (1× / ½× / ¼×)"
          className={cn(
            "flex h-12 min-w-[46px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-bold transition-all active:scale-95",
            detailScale < 1
              ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200"
          )}
        >
          <span className="text-sm leading-none">{scaleLabel}</span>
          <span className="mt-0.5 text-[10px] font-semibold">Size</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => toggleSymmetry("x")}
          title="Toggle Mirror X symmetry"
          className={cn(
            "flex h-12 min-w-[50px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-semibold transition-all active:scale-95",
            symmetry.x
              ? "bg-orange-500 text-white shadow-sm"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200"
          )}
        >
          <FlipHorizontal2 className="h-4 w-4" />
          <span>Mirror</span>
        </button>
      )}

      {/* Rotate 90° */}
      <button
        type="button"
        onClick={() => rotatePart("y", 1)}
        title="Rotate 90° (R)"
        className="flex h-12 min-w-[50px] flex-col items-center justify-center rounded-xl bg-gray-100 px-2 text-[11px] font-semibold text-gray-700 transition-all hover:bg-gray-200 active:scale-95"
      >
        <RotateCw className="h-4 w-4" />
        <span>{yDegrees}°</span>
      </button>

      {/* Color Popover */}
      <Popover open={colorsOpen} onOpenChange={setColorsOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Pick color"
            className="flex h-12 min-w-[50px] flex-col items-center justify-center gap-0.5 rounded-xl bg-gray-100 px-2 text-[11px] font-semibold text-gray-700 transition-all hover:bg-gray-200 active:scale-95"
          >
            <span
              className="h-5 w-5 rounded-full border-2 border-white shadow ring-1 ring-gray-300"
              style={{ backgroundColor: color }}
            />
            <span>Color</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          className="w-72 p-3"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <ToyboxPalettePicker onSelect={() => setColorsOpen(false)} />
        </PopoverContent>
      </Popover>

      {/* Paint */}
      <button
        type="button"
        onClick={() => setMode(COLOR_MODE)}
        className={cn(
          "flex h-12 min-w-[50px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-semibold transition-all active:scale-95",
          mode === COLOR_MODE
            ? "bg-blue-500 text-white shadow-sm"
            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
        )}
      >
        <Paintbrush className="h-4 w-4" />
        <span>Paint</span>
      </button>

      {/* Erase */}
      <button
        type="button"
        onClick={() => setMode(ERASE_MODE)}
        className={cn(
          "flex h-12 min-w-[50px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-semibold transition-all active:scale-95",
          mode === ERASE_MODE
            ? "bg-rose-500 text-white shadow-sm"
            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
        )}
      >
        <Eraser className="h-4 w-4" />
        <span>Erase</span>
      </button>

      <div className="mx-0.5 h-7 w-px bg-gray-200" />

      {/* Undo / Redo */}
      <button
        type="button"
        disabled={!undoStack.length}
        onClick={undo}
        aria-label="Undo"
        className="flex h-12 w-10 items-center justify-center rounded-xl bg-gray-100 text-gray-700 transition-all hover:bg-gray-200 active:scale-95 disabled:opacity-40"
      >
        <Undo2 className="h-4 w-4" />
      </button>
      <button
        type="button"
        disabled={!redoStack.length}
        onClick={redo}
        aria-label="Redo"
        className="flex h-12 w-10 items-center justify-center rounded-xl bg-gray-100 text-gray-700 transition-all hover:bg-gray-200 active:scale-95 disabled:opacity-40"
      >
        <Redo2 className="h-4 w-4" />
      </button>

      <div className="mx-0.5 h-7 w-px bg-gray-200" />

      {/* Play / Stop */}
      <button
        type="button"
        onClick={togglePlayMode}
        className={cn(
          "flex h-12 min-w-[56px] flex-col items-center justify-center rounded-xl px-2 text-[11px] font-bold text-white shadow-sm transition-all active:scale-95",
          playMode
            ? "bg-rose-500 hover:bg-rose-600"
            : "bg-emerald-500 hover:bg-emerald-600"
        )}
      >
        {playMode ? (
          <>
            <Square className="h-4 w-4 fill-current" />
            <span>Stop</span>
          </>
        ) : (
          <>
            <Play className="h-4 w-4 fill-current" />
            <span>Play</span>
          </>
        )}
      </button>
    </div>
  );
};
