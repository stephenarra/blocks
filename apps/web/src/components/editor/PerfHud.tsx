import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Activity, Trash2, X, Zap } from "lucide-react";
import {
  cullOccludedParts,
  partitionPartsIntoChunks,
  type Position,
} from "@blocks/core";
import {
  useActions,
  useLocalState,
  useVisibleParts,
} from "@/stores/editor/useStore";

export interface PerfMetrics {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

const listeners = new Set<(metrics: PerfMetrics) => void>();
let latestMetrics: PerfMetrics = {
  fps: 60,
  frameMs: 16.6,
  drawCalls: 0,
  triangles: 0,
};

const publishMetrics = (metrics: PerfMetrics) => {
  latestMetrics = metrics;
  listeners.forEach((cb) => cb(metrics));
};

/**
 * Lightweight R3F frame sampler mounted inside <Canvas> ONLY when Perf HUD is active.
 * Publishes smoothed FPS & WebGL renderer telemetry at ~4Hz to avoid React churn.
 */
export const PerfSampler = () => {
  const { gl } = useThree();
  const emaMsRef = useRef(16.6);
  const lastPublishRef = useRef(0);

  useFrame((_, delta) => {
    const ms = Math.min(200, delta * 1000);
    emaMsRef.current = emaMsRef.current * 0.85 + ms * 0.15;

    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (now - lastPublishRef.current >= 250) {
      lastPublishRef.current = now;
      const frameMs = emaMsRef.current;
      publishMetrics({
        fps: frameMs > 0.1 ? Math.round(1000 / frameMs) : 60,
        frameMs: Number(frameMs.toFixed(1)),
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
      });
    }
  });

  return null;
};

const buildStressGridPositions = (targetCount: number): Position[] => {
  const side = Math.ceil(Math.cbrt(targetCount));
  const half = Math.floor(side / 2);
  const positions: Position[] = [];
  for (let y = 0; y < side && positions.length < targetCount; y++) {
    for (let x = 0; x < side && positions.length < targetCount; x++) {
      for (let z = 0; z < side && positions.length < targetCount; z++) {
        positions.push([x - half, y, z - half]);
      }
    }
  }
  return positions;
};

/**
 * Floating developer telemetry HUD (?perf=1 or Shift+P).
 * Displays FPS, culling savings, active 16x16x16 chunks, draw calls, and 1-click stress seeds.
 */
export const PerfHudOverlay = () => {
  const { showPerfHud } = useLocalState();
  const { setShowPerfHud, addCubes, reset, setWorldBounds } = useActions();
  const visibleParts = useVisibleParts();
  const [metrics, setMetrics] = useState<PerfMetrics>(latestMetrics);

  useEffect(() => {
    if (!showPerfHud) return;
    listeners.add(setMetrics);
    return () => {
      listeners.delete(setMetrics);
    };
  }, [showPerfHud]);

  const stats = useMemo(() => {
    if (!showPerfHud) {
      return { total: 0, rendered: 0, culledPct: 0, chunks: 0 };
    }
    const culled = cullOccludedParts(visibleParts);
    const chunks = partitionPartsIntoChunks(culled);
    const total = visibleParts.length;
    const rendered = culled.length;
    const culledPct =
      total > 0 ? Math.round(((total - rendered) / total) * 100) : 0;
    return { total, rendered, culledPct, chunks: chunks.length };
  }, [showPerfHud, visibleParts]);

  if (!showPerfHud) return null;

  const seedBlocks = (count: number) => {
    setWorldBounds(null);
    addCubes(buildStressGridPositions(count));
  };

  return (
    <div
      data-testid="perf-hud"
      className="pointer-events-auto absolute bottom-16 left-3 z-20 w-60 rounded-xl border border-slate-700/80 bg-slate-900/90 p-2.5 font-mono text-[11px] text-slate-100 shadow-xl backdrop-blur-md"
    >
      <div className="mb-1.5 flex items-center justify-between border-b border-slate-700/70 pb-1">
        <span className="flex items-center gap-1.5 font-semibold text-emerald-400">
          <Activity className="h-3.5 w-3.5" />
          Perf HUD
        </span>
        <button
          type="button"
          onClick={() => setShowPerfHud(false)}
          aria-label="Close Perf HUD"
          className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        <span className="text-slate-400">FPS</span>
        <span
          className={
            metrics.fps >= 50
              ? "text-right font-bold text-emerald-400"
              : metrics.fps >= 30
                ? "text-right font-bold text-amber-400"
                : "text-right font-bold text-rose-400"
          }
        >
          {metrics.fps} ({metrics.frameMs}ms)
        </span>

        <span className="text-slate-400">Parts</span>
        <span className="text-right">
          {stats.rendered.toLocaleString()} / {stats.total.toLocaleString()}
          {stats.culledPct > 0 && (
            <span className="ml-1 text-emerald-400">(-{stats.culledPct}%)</span>
          )}
        </span>

        <span className="text-slate-400">Chunks (16³)</span>
        <span className="text-right">{stats.chunks}</span>

        <span className="text-slate-400">Draw Calls</span>
        <span className="text-right">{metrics.drawCalls}</span>

        <span className="text-slate-400">Triangles</span>
        <span className="text-right">
          {metrics.triangles.toLocaleString()}
        </span>
      </div>

      <div className="mt-2 flex items-center gap-1 border-t border-slate-700/70 pt-2">
        <button
          type="button"
          onClick={() => seedBlocks(1000)}
          className="flex flex-1 items-center justify-center gap-1 rounded bg-slate-800 px-1.5 py-1 text-[10px] font-semibold text-sky-300 hover:bg-slate-700"
        >
          <Zap className="h-3 w-3" />
          1k
        </button>
        <button
          type="button"
          onClick={() => seedBlocks(5000)}
          className="flex flex-1 items-center justify-center gap-1 rounded bg-slate-800 px-1.5 py-1 text-[10px] font-semibold text-amber-300 hover:bg-slate-700"
        >
          <Zap className="h-3 w-3" />
          5k
        </button>
        <button
          type="button"
          onClick={reset}
          title="Clear scene"
          className="flex items-center justify-center rounded bg-slate-800 px-2 py-1 text-[10px] text-rose-300 hover:bg-slate-700"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
};
