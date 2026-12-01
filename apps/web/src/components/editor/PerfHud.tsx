import { useEffect, useMemo, useRef, useState } from "react";
import { addAfterEffect, useFrame, useThree } from "@react-three/fiber";
import { Activity, Trash2, X, Zap } from "lucide-react";
import {
  cullOccludedParts,
  DEFAULT_COLOR,
  DEFAULT_LAYER_ID,
  DEFAULT_MATERIAL_ID,
  partitionPartsIntoChunks,
  SHAPED_PART_KINDS,
  type Position,
} from "@blocks/core";
import {
  useActions,
  useLocalState,
  useVisibleParts,
} from "@/stores/editor/useStore";
import { planMaterialBatch, type MaterialBatchPlan } from "./batchPlan";

export interface PerfMetrics {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  frameP95: number;
  inputP95: Partial<Record<"orbit" | "hover" | "edit", number>>;
  dpr: number;
  /** True when one BatchedMesh can submit every shape in a single GL call. */
  multiDraw: boolean;
}

const listeners = new Set<(metrics: PerfMetrics) => void>();
let latestMetrics: PerfMetrics = {
  fps: 60,
  frameMs: 16.6,
  drawCalls: 0,
  triangles: 0,
  frameP95: 0,
  inputP95: {},
  dpr: 1,
  multiDraw: false,
};

const publishMetrics = (metrics: PerfMetrics) => {
  latestMetrics = metrics;
  listeners.forEach((cb) => cb(metrics));
};

const p95 = (samples: number[]) =>
  Number((samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1] ?? 0).toFixed(1));

type InputKind = keyof PerfMetrics["inputP95"];

export const PerfSampler = () => {
  const { gl, events } = useThree();
  const emaMsRef = useRef(16.6);
  const frameInterval = useRef<number | undefined>(undefined);

  useFrame((_, delta) => {
    frameInterval.current = delta * 1000;
  });

  useEffect(() => {
    const target = events.connected ?? gl.domElement;
    const pending: Partial<Record<InputKind, number>> = {};
    const inputs: Record<InputKind, number[]> = { orbit: [], hover: [], edit: [] };
    const frames: number[] = [];
    let lastPublish = performance.now();
    let windowStart = lastPublish;
    let inputP95: PerfMetrics["inputP95"] = {};
    let frameP95 = 0;

    const onPointer = (event: Event) => {
      const pointer = event as PointerEvent;
      const kind = pointer.type === "pointerup" ? "edit" : pointer.buttons ? "orbit" : "hover";
      if (pointer.type === "pointerup" && pointer.button !== 0) return;
      pending[kind] ??= pointer.timeStamp;
    };
    const autoReset = gl.info.autoReset;
    // Count the main scene, shadow passes and gizmo together.
    gl.info.autoReset = false;
    const removeAfterEffect = addAfterEffect(() => {
      const interval = frameInterval.current;
      if (interval === undefined) return;
      frameInterval.current = undefined;
      const now = performance.now();
      if (interval > 0) {
        frames.push(interval);
        emaMsRef.current = emaMsRef.current * 0.85 + interval * 0.15;
      }
      for (const kind of Object.keys(inputs) as InputKind[]) {
        const start = pending[kind];
        if (start === undefined) continue;
        inputs[kind].push(Math.max(0, now - start));
        delete pending[kind];
      }
      if (now - windowStart >= 2000) {
        frameP95 = p95(frames);
        frames.length = 0;
        inputP95 = {};
        for (const kind of Object.keys(inputs) as InputKind[]) {
          if (inputs[kind].length) inputP95[kind] = p95(inputs[kind]);
          inputs[kind].length = 0;
        }
        windowStart = now;
      }
      if (now - lastPublish >= 250) {
        lastPublish = now;
        const frameMs = emaMsRef.current;
        publishMetrics({
          fps: Math.round(1000 / frameMs),
          frameMs: Number(frameMs.toFixed(1)),
          frameP95,
          inputP95,
          dpr: gl.getPixelRatio(),
          multiDraw: Boolean(gl.extensions.has("WEBGL_multi_draw")),
          drawCalls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
        });
      }
      gl.info.reset();
    });
    target.addEventListener("pointermove", onPointer, true);
    target.addEventListener("pointerup", onPointer, true);
    return () => {
      removeAfterEffect();
      gl.info.autoReset = autoReset;
      gl.info.reset();
      target.removeEventListener("pointermove", onPointer, true);
      target.removeEventListener("pointerup", onPointer, true);
    };
  }, [events.connected, gl]);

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
const readPerfParams = () =>
  typeof window === "undefined"
    ? new URLSearchParams()
    : new URLSearchParams(window.location.search);

const assignPerfParams = (mutate: (params: URLSearchParams) => void) => {
  const url = new URL(window.location.href);
  url.searchParams.set("perf", "1");
  mutate(url.searchParams);
  window.location.assign(url.toString());
};

export const PerfHudOverlay = () => {
  const { showPerfHud } = useLocalState();
  const { setShowPerfHud, dispatch, reset, setWorldBounds, setExecutionMode } =
    useActions();
  const visibleParts = useVisibleParts();
  const [metrics, setMetrics] = useState<PerfMetrics>(latestMetrics);
  const [mixShapes, setMixShapes] = useState(false);

  useEffect(() => {
    if (!showPerfHud) return;
    listeners.add(setMetrics);
    return () => {
      listeners.delete(setMetrics);
    };
  }, [showPerfHud]);

  const stats = useMemo(() => {
    if (!showPerfHud) {
      return {
        total: 0,
        rendered: 0,
        culledPct: 0,
        chunks: 0,
        plan: null as MaterialBatchPlan | null,
      };
    }
    const culled = cullOccludedParts(visibleParts);
    const chunks = partitionPartsIntoChunks(culled);
    const total = visibleParts.length;
    const rendered = culled.length;
    const culledPct =
      total > 0 ? Math.round(((total - rendered) / total) * 100) : 0;
    return {
      total,
      rendered,
      culledPct,
      chunks: chunks.length,
      plan: planMaterialBatch(chunks),
    };
  }, [showPerfHud, visibleParts]);

  if (!showPerfHud) return null;

  const perfParams = readPerfParams();
  const qualityMode = perfParams.get("perfQuality");
  const batchEnabled = perfParams.get("perfBatch") === "1";

  const seedBlocks = (count: number) => {
    reset();
    setShowPerfHud(true);
    setExecutionMode("edit", { broadcast: false });
    setWorldBounds(null);
    const positions = buildStressGridPositions(count);
    const kinds = mixShapes ? SHAPED_PART_KINDS : (["cube"] as const);
    const buckets = new Map<string, Position[]>();
    for (let i = 0; i < positions.length; i++) {
      const kind = kinds[i % kinds.length]!;
      const list = buckets.get(kind);
      if (list) list.push(positions[i]!);
      else buckets.set(kind, [positions[i]!]);
    }
    for (const [kind, kindPositions] of buckets) {
      dispatch(
        {
          type: "add_parts",
          positions: kindPositions,
          color: DEFAULT_COLOR,
          material: DEFAULT_MATERIAL_ID,
          kind,
          layer: DEFAULT_LAYER_ID,
        },
        { captureUndo: false }
      );
    }
  };

  const plan = stats.plan;
  const chip = (active: boolean) =>
    `rounded px-1.5 py-1 text-[10px] font-semibold ${
      active ? "bg-sky-700 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
    }`;

  return (
    <div
      data-testid="perf-hud"
      data-metrics={JSON.stringify(metrics)}
      data-batch-plan={plan ? JSON.stringify(plan) : ""}
      className="pointer-events-auto absolute bottom-16 left-3 z-20 w-72 rounded-xl border border-slate-700/80 bg-slate-900/90 p-2.5 font-mono text-[11px] text-slate-100 shadow-xl backdrop-blur-md"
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

        <span className="text-slate-400">Frame p95</span>
        <span className="text-right" title="Render interval, excluding input handling">
          {metrics.frameP95 || "—"} ms
        </span>
        <span className="text-slate-400">Input p95</span>
        <span
          className="text-right"
          title="Orbit / hover / edit. Pointer event until the frame finishes submitting."
        >
          {(["orbit", "hover", "edit"] as const)
            .map((kind) => metrics.inputP95[kind] ?? "—")
            .join(" / ")}
        </span>
        <span className="col-span-2 text-right text-[10px] text-slate-500">
          orbit / hover / edit
        </span>

        <span className="text-slate-400">DPR</span>
        <span className="text-right">{metrics.dpr.toFixed(2)}</span>
        <span className="text-slate-400">Multi-draw</span>
        <span className="text-right">{metrics.multiDraw ? "yes" : "no"}</span>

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

        <span className="text-slate-400">Shape draws</span>
        <span className="text-right" title="Instanced groups. Material batching would collapse shapes that share a material.">
          {plan ? `${plan.shapeDraws} → ${plan.materialDraws}` : "—"}
        </span>
        <span className="col-span-2 text-right text-[10px] text-slate-500">
          {plan
            ? batchEnabled && plan.chunkKey
              ? `batching 1 chunk, −${plan.prototypeSaves} groups`
              : plan.prototypeSaves > 0
                ? `1 chunk would save ${plan.prototypeSaves}`
                : "shape splits do not dominate"
            : ""}
        </span>

        <span className="text-slate-400">Triangles</span>
        <span className="text-right">
          {metrics.triangles.toLocaleString()}
        </span>
      </div>

      <div className="mt-2 space-y-1.5 border-t border-slate-700/70 pt-2">
        <div className="flex items-center gap-1">
          {[1000, 10000, 50000].map((count) => (
            <button
              key={count}
              type="button"
              data-testid={`perf-seed-${count}`}
              onClick={() => seedBlocks(count)}
              className="flex flex-1 items-center justify-center gap-1 rounded bg-slate-800 px-1.5 py-1 text-[10px] font-semibold text-sky-300 hover:bg-slate-700"
            >
              <Zap className="h-3 w-3" />
              {count / 1000}k
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              reset();
              setShowPerfHud(true);
              setExecutionMode("edit", { broadcast: false });
            }}
            title="Clear scene"
            className="flex items-center justify-center rounded bg-slate-800 px-2 py-1 text-[10px] text-rose-300 hover:bg-slate-700"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            className={`flex-1 ${chip(!mixShapes)}`}
            onClick={() => setMixShapes(false)}
          >
            Cubes
          </button>
          <button
            type="button"
            data-testid="perf-mix"
            className={`flex-1 ${chip(mixShapes)}`}
            onClick={() => setMixShapes(true)}
          >
            Mixed shapes
          </button>
        </div>
        <div className="flex gap-1">
          {(
            [
              ["Adaptive", null],
              ["Full", "full"],
              ["Low", "low"],
            ] as const
          ).map(([label, value]) => {
            const active =
              value === null
                ? qualityMode !== "full" && qualityMode !== "low"
                : qualityMode === value;
            return (
              <button
                key={label}
                type="button"
                className={`flex-1 ${chip(active)}`}
                onClick={() => {
                  if (active) return;
                  assignPerfParams((params) => {
                    if (value) params.set("perfQuality", value);
                    else params.delete("perfQuality");
                  });
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] leading-tight text-slate-500">
          Adaptive quality is on for every scene. Full, low, and batch reload.
        </p>
        <div className="flex gap-1">
          <button
            type="button"
            className={`flex-1 ${chip(!batchEnabled)}`}
            onClick={() => assignPerfParams((params) => params.delete("perfBatch"))}
          >
            Instanced
          </button>
          <button
            type="button"
            data-testid="perf-batch"
            className={`flex-1 ${chip(batchEnabled)}`}
            onClick={() => assignPerfParams((params) => params.set("perfBatch", "1"))}
          >
            Batch 1 chunk
          </button>
        </div>
      </div>
    </div>
  );
};
