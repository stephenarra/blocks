import { useRef } from "react";
import { Compass, Lock, RotateCcw, Unlock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useActions, useLocalState } from "@/stores/editor/useStore";

export const TurntableControl = () => {
  const { orbitCameraYaw, recenterCamera, setTurntableMode } = useActions();
  const { turntableMode } = useLocalState();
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

  return (
    <div
      data-testid="turntable-control"
      className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-gray-200 bg-white/95 px-2 py-1 shadow-md backdrop-blur"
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
        className="flex h-7 w-28 cursor-grab select-none items-center justify-center gap-1 rounded-full bg-gray-100 px-2 text-[11px] font-medium text-gray-600 touch-none active:cursor-grabbing sm:w-36"
      >
        <Compass className="h-3.5 w-3.5 shrink-0 text-blue-500" />
        <span>Drag to Spin</span>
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
    </div>
  );
};
