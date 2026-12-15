import type { CritterPoseInput, CritterRole, CritterTraits } from "./types";

function ease(x: number) {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
}

// Approach, hold the pose long enough to read, release more slowly.
function beat(
  t: number,
  start: number,
  peak: number,
  end: number,
  rest: number
) {
  return ease((t - start) / (peak - start)) * ease((rest - t) / (rest - end));
}

/** Angles in character space. Sample absolute time so scrubbing and pause are exact. */
export function actingPose(
  input: CritterPoseInput,
  role: CritterRole,
  traits: CritterTraits
) {
  const { phaseOffset: phase, species } = traits;
  const side = Math.sin(phase * 3.7 + 0.6) >= 0 ? 1 : -1;
  const period = 5.6 + traits.quirkPeriod * 0.35;
  const t = (input.time + phase * 0.24) % period;
  let pitch = 0,
    yaw = 0,
    roll = 0,
    turn = 0,
    lean = 0,
    ear = 0;
  if (role === "fisher") {
    // The float moves twice. Freeze on the first hint, brace before the lift.
    const f = input.time % 9;
    const notice = beat(f, 2.91, 3.15, 3.63, 4.02);
    const inspect = beat(f, 4.36, 4.85, 5.35, 6.28);
    pitch = 0.095 * notice - 0.065 * inspect;
    yaw = -0.08 * notice + 0.19 * inspect;
    roll = -0.08 * notice + 0.115 * inspect;
    lean = 0.045 * beat(f, 3.17, 3.51, 3.64, 3.98);
    turn = 0.055 * beat(f, 4.57, 5.03, 5.42, 6.48);
  } else if (input.activity === "handoff" || input.exchange) {
    const x = input.exchange ?? 0;
    pitch =
      0.19 * beat(x, 0, 0.2, 0.46, 0.68) + 0.095 * beat(x, 0.68, 0.78, 0.8, 1);
    roll = side * 0.055 * beat(x, 0.51, 0.72, 0.81, 1);
  } else if (input.activity === "chat") {
    const listen = beat(t, 0.2, 0.62, 1.65, 2.1);
    roll = side * 0.13 * listen;
    ear = listen;
    pitch =
      -0.05 * listen +
      0.14 * beat(t, 1.9, 2.13, 2.19, 2.48) +
      0.085 * beat(t, 2.45, 2.62, 2.66, 2.95);
    lean = 0.06 * beat(t, 0.44, 0.91, 1.8, 2.43);
  } else if (role === "gardener" && input.garden) {
    const { progress, phase: task } = input.garden;
    if (task === "water" || task === "plant" || task === "harvest") {
      pitch = 0.17 * beat(progress, 0, 0.16, 0.69, 1);
      yaw = side * 0.09 * beat(progress, 0.48, 0.72, 0.8, 1);
      lean = 0.08 * beat(progress, 0.1, 0.32, 0.72, 1);
    }
  } else if (input.activity === "repair") {
    // Look down at the joint and follow the mallet through impact.
    pitch = 0.17 + 0.045 * Math.sin(input.time * 7.5 + phase - 0.5);
  } else if (role === "watchtower" || species === "badger") {
    // Check one bank, then the other. The shoulders trail the chin.
    const scan = (s: number) =>
      beat(s, 1, 1.53, 2.46, 3.19) - 0.68 * beat(s, 3.24, 3.69, 4.31, 5.08);
    yaw = side * (input.dusk ? 0.41 : 0.32) * scan(t);
    turn = side * 0.095 * scan(t - 0.19);
    pitch = -0.065 * Math.abs(scan(t));
    roll = -0.13 * yaw;
  } else if (role === "carter" || species === "hedgehog") {
    // Peer over the load, then straighten to find the path.
    const check = beat(t, 1.16, 1.72, 2.31, 3.03);
    pitch = 0.22 * check - 0.075 * beat(t, 2.84, 3.28, 3.67, 4.4);
    roll = side * 0.11 * check;
    yaw = side * 0.14 * check;
    lean = 0.067 * beat(t, 1.38, 1.98, 2.49, 3.26);
  } else {
    // A rustle catches one ear before the courier turns back for a second look.
    ear = beat(t, 0.78, 0.97, 1.62, 2.24);
    const look =
      beat(t, 1.03, 1.31, 1.83, 2.32) + 0.65 * beat(t, 2.31, 2.51, 2.74, 3.24);
    yaw = side * (traits.personality === "curious" ? 0.35 : 0.25) * look;
    roll = side * 0.1 * look;
    turn = side * 0.07 * beat(t, 1.22, 1.62, 1.94, 2.58);
    pitch =
      -0.075 * look +
      (input.loaded ? 0.18 * beat(t, 3.52, 3.9, 4.18, 4.81) : 0);
  }
  return { pitch, yaw, roll, turn, lean, ear };
}
