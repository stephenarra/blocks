import { Magnet, RotateCw } from "lucide-react";
import { DETAIL_SCALES, listPartDefinitions, type DetailScale } from "@blocks/core";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import { useActions, useLocalState } from "@/stores/editor/useStore";

const SHAPE_PARTS = listPartDefinitions("shape");

const SCALE_LABELS: Record<DetailScale, string> = {
  1: "1×",
  0.5: "½×",
  0.25: "¼×",
};

export const PartPicker = () => {
  const {
    setPartKind,
    rotatePart,
    resetPartRotation,
    setDetailScale,
    toggleAutoOrient,
  } = useActions();
  const { partKind, partRotation, detailScale, autoOrient } = useLocalState();
  const yDegrees = (partRotation[1] ?? 0) * 90;
  const xDegrees = (partRotation[0] ?? 0) * 90;
  const hasRotation =
    partRotation[0] !== 0 || partRotation[1] !== 0 || partRotation[2] !== 0;

  return (
    <div className="p-2">
      <div className="flex items-center justify-between">
        <Label>Shape</Label>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleAutoOrient}
            title="Magnetic Auto-Orient: aligns parts outward along surface normals"
            className={cn(
              "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors",
              autoOrient
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-gray-200 bg-white text-gray-500 hover:bg-gray-100"
            )}
          >
            <Magnet className="h-3 w-3" />
            <span>Snap</span>
          </button>
          <button
            type="button"
            onClick={() => rotatePart("y", 1)}
            title="Rotate 90° (R) · Shift+R to tilt"
            className="inline-flex items-center gap-1 rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-gray-700 hover:bg-gray-100"
          >
            <RotateCw className="h-3 w-3" />
            <span>
              {yDegrees}°{xDegrees > 0 ? ` / ${xDegrees}°` : ""}
            </span>
          </button>
          {hasRotation && (
            <button
              type="button"
              onClick={resetPartRotation}
              title="Reset rotation"
              className="rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] text-gray-500 hover:bg-gray-100"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 1-tap Detail Scale (1x / 1/2x / 1/4x) */}
      <div className="mt-1.5 flex items-center justify-between gap-1 rounded-md bg-gray-100 p-0.5">
        {DETAIL_SCALES.map((scale) => (
          <button
            key={scale}
            type="button"
            onClick={() => setDetailScale(scale)}
            className={cn(
              "flex-1 rounded py-0.5 text-[11px] font-semibold transition-colors",
              detailScale === scale
                ? "bg-white text-blue-600 shadow-sm"
                : "text-gray-600 hover:text-gray-900"
            )}
          >
            {SCALE_LABELS[scale]}
          </button>
        ))}
      </div>

      <div className="mt-1.5 grid grid-cols-4 gap-1">
        {SHAPE_PARTS.map((part) => (
          <button
            key={part.kind}
            type="button"
            onClick={() => setPartKind(part.kind)}
            className={cn(
              "rounded border px-1.5 py-1 text-xs font-medium transition-colors",
              partKind === part.kind
                ? "border-blue-500 bg-blue-500 text-white"
                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
            )}
          >
            {part.label}
          </button>
        ))}
      </div>
    </div>
  );
};
