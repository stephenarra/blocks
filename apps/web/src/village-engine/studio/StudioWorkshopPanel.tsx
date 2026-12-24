/**
 * Hero Studio Animation Workshop panel for critters.
 *
 * Controlled React surface for `CritterWorkshopControls` + gesture selector.
 * Mount it beside `mountHeroStudio` when the active Studio asset is a critter
 * and forward changes to `studioApi.setWorkshop` / `studioApi.setGesture`.
 */

import type { CSSProperties } from "react";

import {
  CRITTER_GESTURES,
  type CritterGesture,
  type CritterWorkshopControls,
} from "../critters/critterWorkshop";
import type { CrateExerciseStatus } from "./studioCrateExercise";

export interface StudioWorkshopPanelProps {
  controls: CritterWorkshopControls;
  gesture: CritterGesture;
  onChange: (next: Partial<CritterWorkshopControls>) => void;
  onGesture: (gesture: CritterGesture) => void;
  /** Replayable crate exercise status + controls (shown when mounted in Hero Studio). */
  crateExercise?: CrateExerciseStatus;
  onCrateExercise?: (active: boolean) => void;
  onCrateReplay?: () => void;
  onCrateTime?: (time: number) => void;
  style?: CSSProperties;
}

export const STUDIO_GESTURE_LABELS: Record<CritterGesture, string> = {
  none: "None",
  tug: "Tug",
  stumble: "Stumble",
  inspect: "Inspect",
  water: "Water",
  plant: "Plant",
  offer: "Offer",
  accept: "Accept",
  wave: "Wave",
  bow: "Bow",
  rest: "Rest",
  cheer: "Cheer",
  wary: "Wary",
  trade: "Trade",
};

const FONT =
  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";

const panelStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  width: 244,
  maxWidth: "calc(100vw - 32px)",
  padding: "12px 14px",
  borderRadius: 16,
  border: "1px solid rgba(122, 96, 64, 0.24)",
  background: "rgba(248, 241, 224, 0.9)",
  boxShadow: "0 2px 12px rgba(84, 62, 38, 0.14)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  color: "#4b3928",
  fontFamily: FONT,
  fontSize: 12.5,
  userSelect: "none",
  boxSizing: "border-box",
};

const headerStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
};

const titleStyle: CSSProperties = {
  fontSize: 13.5,
  fontWeight: 600,
  letterSpacing: "0.03em",
};

const rowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
};

const labelStyle: CSSProperties = {
  minWidth: 70,
  letterSpacing: "0.02em",
};

const rangeStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  accentColor: "#98593a",
};

const valueStyle: CSSProperties = {
  width: 36,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  opacity: 0.75,
};

const pillButtonStyle = (active: boolean): CSSProperties => ({
  minWidth: 44,
  minHeight: 44,
  padding: "0 12px",
  borderRadius: 999,
  border: active ? "1px solid rgba(90, 54, 32, 0.5)" : "1px solid rgba(122, 96, 64, 0.28)",
  background: active
    ? "linear-gradient(180deg, #b9724c, #98593a)"
    : "rgba(255, 250, 238, 0.75)",
  color: active ? "#fbf4e4" : "#5b4630",
  fontFamily: FONT,
  fontSize: 12.5,
  letterSpacing: "0.015em",
  cursor: "pointer",
  touchAction: "manipulation",
});

const selectStyle: CSSProperties = {
  flex: 1,
  minHeight: 36,
  borderRadius: 10,
  border: "1px solid rgba(122, 96, 64, 0.28)",
  background: "rgba(255, 250, 238, 0.86)",
  color: "#4b3928",
  fontFamily: FONT,
  fontSize: 12.5,
  padding: "0 8px",
};

function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "0.00";
}

export function StudioWorkshopPanel({
  controls,
  gesture,
  onChange,
  onGesture,
  crateExercise,
  onCrateExercise,
  onCrateReplay,
  onCrateTime,
  style,
}: StudioWorkshopPanelProps) {
  const playing = controls.playing;
  return (
    <aside
      aria-label="Animation Workshop"
      style={{ ...panelStyle, ...style }}
    >
      <div style={headerStyle}>
        <span style={titleStyle}>Animation Workshop</span>
        <button
          type="button"
          aria-label={playing ? "Pause animation" : "Play animation"}
          aria-pressed={!playing}
          onClick={() => onChange({ playing: !playing })}
          style={pillButtonStyle(!playing)}
        >
          {playing ? "Pause" : "Play"}
        </button>
      </div>

      <label style={rowStyle}>
        <span style={labelStyle}>Speed</span>
        <input
          type="range"
          aria-label="Animation speed"
          min={0.25}
          max={2}
          step={0.05}
          value={controls.speed}
          onChange={(event) => onChange({ speed: Number(event.target.value) })}
          style={rangeStyle}
        />
        <span style={valueStyle}>{formatNumber(controls.speed)}</span>
      </label>

      <label style={rowStyle}>
        <span style={labelStyle}>Weight</span>
        <input
          type="range"
          aria-label="Carry weight"
          min={0}
          max={1}
          step={0.01}
          value={controls.weight}
          onChange={(event) => onChange({ weight: Number(event.target.value) })}
          style={rangeStyle}
        />
        <span style={valueStyle}>{formatNumber(controls.weight)}</span>
      </label>

      <label style={rowStyle}>
        <span style={labelStyle}>Gaze X</span>
        <input
          type="range"
          aria-label="Gaze horizontal"
          min={-1}
          max={1}
          step={0.05}
          value={controls.gazeX}
          onChange={(event) => onChange({ gazeX: Number(event.target.value) })}
          style={rangeStyle}
        />
        <span style={valueStyle}>{formatNumber(controls.gazeX)}</span>
      </label>

      <label style={rowStyle}>
        <span style={labelStyle}>Gaze Y</span>
        <input
          type="range"
          aria-label="Gaze vertical"
          min={-1}
          max={1}
          step={0.05}
          value={controls.gazeY}
          onChange={(event) => onChange({ gazeY: Number(event.target.value) })}
          style={rangeStyle}
        />
        <span style={valueStyle}>{formatNumber(controls.gazeY)}</span>
      </label>

      <label style={rowStyle}>
        <span style={labelStyle}>Prop lift</span>
        <input
          type="range"
          aria-label="Prop lift"
          min={0}
          max={1}
          step={0.01}
          value={controls.propLift}
          onChange={(event) =>
            onChange({ propLift: Number(event.target.value) })
          }
          style={rangeStyle}
        />
        <span style={valueStyle}>{formatNumber(controls.propLift)}</span>
      </label>

      <div style={rowStyle}>
        <span style={labelStyle}>Foot contact</span>
        <button
          type="button"
          aria-label="Foot contact"
          aria-pressed={controls.contact}
          onClick={() => onChange({ contact: !controls.contact })}
          style={pillButtonStyle(controls.contact)}
        >
          {controls.contact ? "On" : "Off"}
        </button>
      </div>

      <label style={rowStyle}>
        <span style={labelStyle}>Gesture</span>
        <select
          aria-label="Gesture"
          value={gesture}
          onChange={(event) => {
            const next = event.target.value;
            if ((CRITTER_GESTURES as readonly string[]).includes(next)) {
              onGesture(next as CritterGesture);
            }
          }}
          style={selectStyle}
        >
          {CRITTER_GESTURES.map((id) => (
            <option key={id} value={id}>
              {STUDIO_GESTURE_LABELS[id]}
            </option>
          ))}
        </select>
      </label>

      {crateExercise && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            paddingTop: 8,
            borderTop: "1px solid rgba(122, 96, 64, 0.22)",
          }}
        >
          <div style={rowStyle}>
            <span style={{ ...titleStyle, fontSize: 12.5 }}>Crate exercise</span>
            <div style={{ display: "flex", gap: 5 }}>
              <button
                type="button"
                aria-label="Crate exercise"
                aria-pressed={crateExercise.active}
                onClick={() => onCrateExercise?.(!crateExercise.active)}
                style={{
                  ...pillButtonStyle(crateExercise.active),
                  minWidth: 40,
                  padding: "0 9px",
                }}
              >
                {crateExercise.active ? "On" : "Off"}
              </button>
              {crateExercise.active && (
                <button
                  type="button"
                  aria-label="Replay crate exercise"
                  onClick={() => onCrateReplay?.()}
                  style={{
                    ...pillButtonStyle(false),
                    minWidth: 40,
                    padding: "0 9px",
                  }}
                >
                  Replay
                </button>
              )}
            </div>
          </div>

          {crateExercise.active && (
            <>
              <div style={rowStyle}>
                <span style={labelStyle}>Stage</span>
                <span
                  role="status"
                  aria-label="Crate exercise phase"
                  data-crate-phase={crateExercise.phase}
                  data-crate-completed={crateExercise.completed ? "true" : "false"}
                  style={{ flex: 1, textAlign: "right", fontWeight: 600 }}
                >
                  {crateExercise.phaseLabel}
                </span>
              </div>

              <label style={rowStyle}>
                <span style={labelStyle}>Timeline</span>
                <input
                  type="range"
                  aria-label="Crate exercise timeline"
                  min={0}
                  max={crateExercise.duration}
                  step={0.01}
                  value={Math.min(crateExercise.duration, crateExercise.time)}
                  onChange={(event) =>
                    onCrateTime?.(Number(event.target.value))
                  }
                  style={rangeStyle}
                />
                <span style={valueStyle}>{formatNumber(crateExercise.time)}</span>
              </label>

              <div
                aria-label="Crate exercise contacts"
                data-crate-grounded={crateExercise.crateGrounded ? "true" : "false"}
                data-crate-hand-contact={crateExercise.handContact ? "true" : "false"}
                data-crate-empty-handed={crateExercise.emptyHanded ? "true" : "false"}
                style={{ fontSize: 11.5, lineHeight: 1.35, opacity: 0.8 }}
              >
                {crateExercise.emptyHanded
                  ? "Crate grounded · Empty-handed"
                  : `${crateExercise.crateGrounded ? "Crate grounded" : "Crate lifted"} · ${
                      crateExercise.handContact ? "Hands on crate" : "Hands clear"
                    }`}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}

export default StudioWorkshopPanel;
