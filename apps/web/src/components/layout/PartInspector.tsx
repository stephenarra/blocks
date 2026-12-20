"use client";

import {
  ArrowDown,
  ArrowUp,
  Cable,
  Lock,
  LockOpen,
  RotateCw,
  X,
} from "lucide-react";
import {
  BUILTIN_DECALS,
  getPartDefinition,
  getPartSensorConfig,
  isTriggerPartKind,
  isVisualSensorPartKind,
  SENSOR_TARGET_MODES,
  WIRE_MODE_COLORS,
  WIRE_TRIGGER_MODES,
  type DecalId,
  type SensorTargetMode,
  type WireTriggerMode,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { cn } from "@/lib/utils";
import {
  useActions,
  useLocalState,
  useSharedState,
} from "@/stores/editor/useStore";

const TARGET_LABELS: Record<SensorTargetMode, string> = {
  rival: "Rival",
  ground: "Ground",
  wall: "Wall",
  any: "Any",
};

const MODE_LABELS: Record<WireTriggerMode, string> = {
  while_active: "While Active",
  pulse: "Pulse 1s",
  toggle: "Toggle",
  invert: "Invert",
};

const STATIC_BY_DEFAULT_KINDS = new Set([
  "chute",
  "bumper",
  "turret",
  "pressure_plate",
  "switch",
  "lamp",
  "launcher",
  "spawner",
  "feeder",
  "conveyor",
  "sensor",
  "pusher",
  "collector",
]);

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
}

const SliderRow = ({
  label,
  value,
  min,
  max,
  step,
  unit = "",
  onChange,
}: SliderRowProps) => (
  <label className="flex flex-col gap-1">
    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
      <span>{label}</span>
      <span className="tabular-nums font-bold text-slate-900">
        {Number(value.toFixed(2))}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer accent-blue-600"
    />
  </label>
);

export const PartInspector = ({
  embedded = false,
  showWires = true,
}: {
  embedded?: boolean;
  showWires?: boolean;
}) => {
  const { selected } = useLocalState();
  const { parts, wires } = useSharedState();
  const {
    dispatch,
    updateSelectedProps,
    updateWire,
    nudgeSelected,
    rotatePart,
    startWireFromSelected,
    selectCubes,
  } = useActions();

  if (!embedded || selected.length === 0) return null;
  const firstId = selected[0];
  const part = firstId ? parts[firstId] : undefined;
  if (!part) return null;

  const def = getPartDefinition(part.kind);
  const props = part.props ?? {};
  const isSensor = isVisualSensorPartKind(part.kind);
  const sensorCfg = isSensor ? getPartSensorConfig(part) : null;
  const isTrigger = isTriggerPartKind(part.kind);

  const cycleTarget = () => {
    if (!firstId || !sensorCfg) return;
    const idx = SENSOR_TARGET_MODES.indexOf(sensorCfg.target);
    const nextTarget =
      SENSOR_TARGET_MODES[(idx + 1) % SENSOR_TARGET_MODES.length]!;
    updateSelectedProps({ target: nextTarget });
    for (const wire of Object.values(wires ?? {})) {
      if (wire.fromPartId === firstId) {
        updateWire(wire.id, { condition: { target: nextTarget } });
      }
    }
  };

  const cycleMode = () => {
    if (!firstId || !sensorCfg) return;
    const idx = WIRE_TRIGGER_MODES.indexOf(sensorCfg.mode);
    const nextMode =
      WIRE_TRIGGER_MODES[(idx + 1) % WIRE_TRIGGER_MODES.length]!;
    updateSelectedProps({ mode: nextMode });
    for (const wire of Object.values(wires ?? {})) {
      if (wire.fromPartId === firstId) {
        updateWire(wire.id, {
          condition: {
            mode: nextMode,
            ...(nextMode === "pulse" ? { pulseDurationSec: 1.0 } : {}),
          },
          color: WIRE_MODE_COLORS[nextMode],
        });
      }
    }
  };

  const isPinned =
    typeof props.staticBody === "boolean"
      ? props.staticBody
      : STATIC_BY_DEFAULT_KINDS.has(part.kind);

  const mass =
    typeof props.mass === "number" ? props.mass : def.physics.mass;
  const restitution =
    typeof props.restitution === "number"
      ? props.restitution
      : def.physics.restitution;

  const thrustForce =
    typeof props.thrustForce === "number" ? props.thrustForce : 22;
  const thrusterNeedsSignal = props.needsSignal !== false;

  const turretFireRate =
    typeof props.fireRate === "number" ? props.fireRate : 0.9;
  const turretRadius =
    typeof props.pulseRadius === "number" ? props.pulseRadius : 7;
  const turretForce =
    typeof props.pulseForce === "number" ? props.pulseForce : 11;
  const turretNeedsSignal = props.needsSignal === true;

  const patrolSpeed = typeof props.speed === "number" ? props.speed : 4.5;
  const patrolTurn =
    typeof props.turnInterval === "number" ? props.turnInterval : 2.4;

  const bounceBoost =
    typeof props.bounceBoost === "number" ? props.bounceBoost : 12;
  const launchForce =
    typeof props.launchForce === "number" ? props.launchForce : 15;
  const triggerRadius =
    typeof props.triggerRadius === "number" ? props.triggerRadius : 1.4;

  return (
    <aside
      data-testid="part-inspector"
      aria-label="Object Inspector"
      className="pointer-events-auto flex max-h-80 w-full flex-col gap-3 overflow-y-auto rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-xl backdrop-blur-xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15"
            style={{ backgroundColor: part.color }}
          />
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-slate-900">
              {def.label}
              {selected.length > 1 ? ` (+${selected.length - 1})` : ""}
            </div>
            <div className="text-[10px] font-medium text-slate-500">
              Y: {part.position[1]}
              {` · ${isPinned ? "Pinned (Static)" : "Dynamic"}`}
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close inspector"
          onClick={() => selectCubes([])}
          className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {showWires && sensorCfg && (
        <div className="flex flex-wrap gap-1">
          <Button
            aria-label="Cycle sensor target"
            onClick={cycleTarget}
            className="h-8 rounded-full border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
          >
            When: {TARGET_LABELS[sensorCfg.target]}
          </Button>
          <Button
            aria-label="Cycle wire trigger mode"
            onClick={cycleMode}
            className="h-8 rounded-full border border-cyan-200 bg-cyan-50 px-2.5 text-[11px] font-bold text-cyan-800 hover:bg-cyan-100"
          >
            Do: {MODE_LABELS[sensorCfg.mode]}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-2 py-1">
          <span className="text-[11px] font-semibold text-slate-600">Height</span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Lower object"
              onClick={() => nudgeSelected([0, -1, 0])}
              className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-700 hover:bg-white"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Lift object"
              onClick={() => nudgeSelected([0, 1, 0])}
              className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-700 hover:bg-white"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <Button
          onClick={() => updateSelectedProps({ staticBody: !isPinned })}
          className={cn(
            "flex h-8 items-center justify-center gap-1.5 rounded-xl border text-[11px] font-semibold",
            isPinned
              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          )}
        >
          {isPinned ? (
            <Lock className="h-3 w-3" aria-hidden="true" />
          ) : (
            <LockOpen className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{isPinned ? "Pinned" : "Free"}</span>
        </Button>

        {showWires && (isTrigger || isSensor) && (
          <Button
            onClick={startWireFromSelected}
            className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100"
          >
            <Cable className="h-3 w-3" aria-hidden="true" />
            <span>Wire →</span>
          </Button>
        )}

        <Button
          onClick={() => rotatePart("y", 1)}
          className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
        >
          <RotateCw className="h-3 w-3" aria-hidden="true" />
          <span>Rotate</span>
        </Button>
      </div>

      {/* Tailored Physics & Behavior Sliders */}
      <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-2.5">
        {part.kind === "thruster" && (
          <>
            <SliderRow
              label="Thrust Power"
              value={thrustForce}
              min={6}
              max={50}
              step={2}
              onChange={(v) => updateSelectedProps({ thrustForce: v })}
            />
            <button
              type="button"
              onClick={() =>
                updateSelectedProps({ needsSignal: !thrusterNeedsSignal })
              }
              className={cn(
                "flex h-8 items-center justify-between rounded-xl border px-2.5 text-[11px] font-semibold transition-colors",
                thrusterNeedsSignal
                  ? "border-cyan-200 bg-cyan-50 text-cyan-800"
                  : "border-orange-200 bg-orange-50 text-orange-800"
              )}
            >
              <span>Power Mode</span>
              <span>{thrusterNeedsSignal ? "Switch / Wire" : "Always On"}</span>
            </button>
          </>
        )}

        {part.kind === "turret" && (
          <>
            <SliderRow
              label="Fire Rate"
              value={turretFireRate}
              min={0.3}
              max={4}
              step={0.1}
              unit="/s"
              onChange={(v) => updateSelectedProps({ fireRate: v })}
            />
            <SliderRow
              label="Range"
              value={turretRadius}
              min={3}
              max={16}
              step={1}
              onChange={(v) => updateSelectedProps({ pulseRadius: v })}
            />
            <SliderRow
              label="Knockback"
              value={turretForce}
              min={4}
              max={25}
              step={1}
              onChange={(v) => updateSelectedProps({ pulseForce: v })}
            />
            <button
              type="button"
              onClick={() =>
                updateSelectedProps({ needsSignal: !turretNeedsSignal })
              }
              className={cn(
                "flex h-8 items-center justify-between rounded-xl border px-2.5 text-[11px] font-semibold transition-colors",
                turretNeedsSignal
                  ? "border-cyan-200 bg-cyan-50 text-cyan-800"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
              )}
            >
              <span>Activation</span>
              <span>{turretNeedsSignal ? "Switch / Wire" : "Auto-Guard"}</span>
            </button>
          </>
        )}

        {part.kind === "patrol_bot" && (
          <>
            <SliderRow
              label="Patrol Speed"
              value={patrolSpeed}
              min={1}
              max={12}
              step={0.5}
              onChange={(v) => updateSelectedProps({ speed: v })}
            />
            <SliderRow
              label="Turn Cadence"
              value={patrolTurn}
              min={0.6}
              max={6}
              step={0.2}
              unit="s"
              onChange={(v) => updateSelectedProps({ turnInterval: v })}
            />
          </>
        )}

        {part.kind === "bumper" && (
          <SliderRow
            label="Bounce Boost"
            value={bounceBoost}
            min={4}
            max={28}
            step={1}
            onChange={(v) => updateSelectedProps({ bounceBoost: v })}
          />
        )}

        {part.kind === "launcher" && (
          <SliderRow
            label="Launch Force"
            value={launchForce}
            min={6}
            max={30}
            step={1}
            onChange={(v) => updateSelectedProps({ launchForce: v })}
          />
        )}

        {part.kind === "pressure_plate" && (
          <SliderRow
            label="Sense Radius"
            value={triggerRadius}
            min={0.8}
            max={4}
            step={0.2}
            onChange={(v) => updateSelectedProps({ triggerRadius: v })}
          />
        )}

        {part.kind === "feeder" && (
          <SliderRow
            label="Spawn Interval"
            value={
              typeof props.intervalSec === "number" ? props.intervalSec : 1.25
            }
            min={0.3}
            max={4}
            step={0.05}
            unit="s"
            onChange={(v) => updateSelectedProps({ intervalSec: v })}
          />
        )}

        {part.kind === "conveyor" && (
          <SliderRow
            label="Belt Speed"
            value={typeof props.speed === "number" ? props.speed : 1.5}
            min={0.5}
            max={4}
            step={0.1}
            unit="/s"
            onChange={(v) => updateSelectedProps({ speed: v })}
          />
        )}

        {part.kind === "sensor" && (
          <>
            <SliderRow
              label="Sense Range"
              value={typeof props.range === "number" ? props.range : 1}
              min={0}
              max={5}
              step={1}
              onChange={(v) => updateSelectedProps({ range: v })}
            />
            <div className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[10px] font-semibold text-slate-500">
              Detects items in front (-Z) and drives wired pushers.
            </div>
          </>
        )}

        {part.kind === "pusher" && (
          <>
            <SliderRow
              label="Push Speed"
              value={typeof props.speed === "number" ? props.speed : 2.5}
              min={0.5}
              max={6}
              step={0.1}
              unit="/s"
              onChange={(v) => updateSelectedProps({ speed: v })}
            />
            <button
              type="button"
              onClick={() =>
                updateSelectedProps({
                  requiresSignal: props.requiresSignal !== true,
                })
              }
              className={cn(
                "flex h-8 items-center justify-between rounded-xl border px-2.5 text-[11px] font-semibold transition-colors",
                props.requiresSignal === true
                  ? "border-cyan-200 bg-cyan-50 text-cyan-800"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              )}
            >
              <span>Signal Gate</span>
              <span>
                {props.requiresSignal === true ? "Wire Required" : "Auto"}
              </span>
            </button>
          </>
        )}

        {/* Universal Physics Tuning for dynamic parts (especially Balls, Capsules, Blocks) */}
        {!isPinned && (
          <>
            <SliderRow
              label="Weight (Mass)"
              value={mass}
              min={0.2}
              max={5}
              step={0.1}
              onChange={(v) => updateSelectedProps({ mass: v })}
            />
            <SliderRow
              label="Bounciness"
              value={restitution}
              min={0}
              max={1.4}
              step={0.05}
              onChange={(v) => updateSelectedProps({ restitution: v })}
            />
          </>
        )}
        {/* Surface Decal Picker */}
        <div className="space-y-1.5 border-t border-slate-100 pt-2">
          <div className="text-[11px] font-semibold text-slate-600">Decal</div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: "update_parts",
                  ids: [...selected],
                  patch: { decal: undefined },
                })
              }
              className={cn(
                "rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition",
                !part.decal
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              None
            </button>
            {BUILTIN_DECALS.map((d) => {
              const active = part.decal === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: "update_parts",
                      ids: [...selected],
                      patch: { decal: d.id as DecalId },
                    })
                  }
                  className={cn(
                    "rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition",
                    active
                      ? "border-blue-500 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

      </div>
    </aside>
  );
};
