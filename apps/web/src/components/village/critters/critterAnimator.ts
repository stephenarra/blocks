import type * as T from "three";
import type { CritterPoseInput, CritterRole, CritterTraits } from "./types";

export interface CritterRigPivots {
  hipPivot: T.Group;
  torsoPivot: T.Group;
  headPivot: T.Group;
  leftEarPivot: T.Group;
  rightEarPivot: T.Group;
  leftArmPivot: T.Group;
  rightArmPivot: T.Group;
  leftLegPivot: T.Group;
  rightLegPivot: T.Group;
  tailPivot: T.Group;
  baseHipY: number;
  role: CritterRole;
  traits: CritterTraits;
  basket?: T.Mesh;
  mallet?: T.Mesh;
  lanternStaff?: T.Mesh;
  lanternLight?: T.PointLight;
  wateringCan?: T.Mesh;
  waterStream?: T.Mesh;
  wheelbarrowWheel?: T.Mesh;
  fishingRig?: { update: (time: number, head: T.Object3D) => void };
}

/** Smooth 0..1 pulse that fires briefly once every `period` seconds. */
function periodicPulse(time: number, phase: number, period: number, width = 0.45): number {
  const local = ((time + phase) % period + period) % period;
  if (local > width) return 0;
  return Math.sin((local / width) * Math.PI);
}

/**
 * Composable 3-layer procedural animator for Beatrix Potter / Redwall woodland critters:
 *   1. Species locomotion gait (Rabbit hop, Hedgehog waddle, Badger stride, Otter lope)
 *   2. Upper-body activity layer (carry, handoff, chat, ward, repair, garden, fish)
 *   3. Personality & procedural micro-quirks (ear twitches, curious double-looks, lantern glow)
 */
export function applyCritterPose(rig: CritterRigPivots, input: CritterPoseInput): void {
  const {
    hipPivot,
    torsoPivot,
    headPivot,
    leftEarPivot,
    rightEarPivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    tailPivot,
    baseHipY,
    role,
    traits,
    basket,
    mallet,
    lanternStaff,
    lanternLight,
    wateringCan,
    waterStream,
    wheelbarrowWheel,
    fishingRig,
  } = rig;

  const t = input.time;
  const phase = traits.phaseOffset;
  const breathe = Math.sin(t * 2.25 + phase);
  const exchange = input.exchange ?? 0;
  const reach = Math.sin(exchange * Math.PI);

  // Reset per-frame accumulators
  hipPivot.position.set(0, baseHipY, 0);
  hipPivot.rotation.set(0, 0, 0);
  torsoPivot.rotation.set(0, 0, 0);
  headPivot.rotation.set(0, 0, 0);
  leftArmPivot.rotation.set(0, 0, 0);
  rightArmPivot.rotation.set(0, 0, 0);
  leftLegPivot.rotation.set(0, 0, 0);
  leftLegPivot.position.y = 0;
  rightLegPivot.rotation.set(0, 0, 0);
  rightLegPivot.position.y = 0;
  tailPivot.rotation.set(0, 0, 0);

  // Resting ear cant + procedural spontaneous ear twitch
  const [elZ, erZ, elX, erX] = traits.earRest;
  const earTwitch = periodicPulse(t, phase * 1.7, traits.quirkPeriod, 0.28);
  leftEarPivot.rotation.set(elX - earTwitch * 0.14, 0, elZ - earTwitch * 0.18);
  rightEarPivot.rotation.set(erX, 0, erZ + earTwitch * 0.06);

  // Basket / produce crate visibility & handoff reach
  if (basket) {
    const showBasket =
      role === "vendor"
        ? exchange >= 0.45
        : Boolean(input.loaded) && exchange < 0.5;
    basket.visible = showBasket;
    basket.position.set(0, 0.14 + 0.04 * reach, 0.23 + 0.055 * reach);
  }

  // Mallet visibility (rabbits when walking/repairing without carrying a basket)
  if (mallet) {
    mallet.visible =
      traits.species === "rabbit" &&
      !basket?.visible &&
      role !== "carter" &&
      role !== "fisher";
  }

  // --- SPECIALIZED STATIONED ROLES: FISHER ---
  if (fishingRig) {
    fishingRig.update(t, headPivot);
    // Gentle otter tail counterbalance over the brook
    tailPivot.rotation.y = Math.sin(t * 1.4 + phase) * 0.22;
    tailPivot.rotation.x = -0.18 + Math.sin(t * 0.9 + phase) * 0.05;
    leftArmPivot.rotation.x = -0.55;
    rightArmPivot.rotation.x = -0.62 + Math.sin(t * 1.6) * 0.06;
    return;
  }

  // --- SPECIALIZED STATIONED ROLES: WATCHTOWER BADGER WARDEN ---
  if (role === "watchtower") {
    const alert = input.dusk ? 1 : 0;
    hipPivot.position.y = baseHipY + 0.006 * breathe;
    torsoPivot.rotation.x = 0.04 + 0.06 * alert;
    headPivot.rotation.y =
      Math.sin(t * (alert ? 1.05 : 0.55) + phase) * (alert ? 0.34 : 0.18);
    headPivot.rotation.x = alert ? 0.08 : 0.02 * breathe;
    // Left arm rests on parapet; right arm raises crooked lantern staff high at Dusk!
    leftArmPivot.rotation.x = -0.35;
    rightArmPivot.rotation.x = alert
      ? -1.08 + Math.sin(t * 2.1 + phase) * 0.05
      : -0.45 + Math.sin(t * 1.1 + phase) * 0.03;
    rightArmPivot.rotation.z = alert ? -0.14 : -0.06;
    if (lanternStaff) {
      lanternStaff.rotation.x = alert ? 0.42 : 0.15;
    }
    if (lanternLight) {
      const flicker = 0.92 + 0.08 * Math.sin(t * 9.5 + phase);
      lanternLight.intensity = (alert ? 1.85 : 0.55) * flicker;
    }
    return;
  }

  // --- SPECIALIZED ROLE: KITCHEN GARDENER ---
  if (role === "gardener" && input.garden && wateringCan && waterStream) {
    const g = input.garden;
    const pour = g.phase === "water" ? Math.sin(Math.PI * g.progress) : 0;
    const bend =
      g.phase === "plant" || g.phase === "harvest"
        ? Math.sin(Math.PI * g.progress)
        : 0;
    wateringCan.visible = g.phase === "water";
    wateringCan.rotation.x = 0.52 * pour;
    waterStream.visible = pour > 0.46;
    waterStream.rotation.x = -wateringCan.rotation.x;
    waterStream.scale.y = 0.75 + 0.08 * Math.sin(t * 17);

    torsoPivot.rotation.x = 0.48 * bend + 0.08 * pour + 0.1 * reach;
    headPivot.rotation.x = 0.1 + 0.18 * (bend + pour + reach);
    headPivot.rotation.y = 0.14 * Math.sin(t * 1.8 + phase);
    leftArmPivot.rotation.x = -0.55 * pour - 0.72 * bend - 0.5 * reach;
    rightArmPivot.rotation.x = -0.68 * pour - 0.72 * bend - 0.5 * reach;

    const stride = (input.distance * Math.PI * traits.cadenceScale) / 0.24;
    if (input.moving) {
      leftLegPivot.rotation.x = 0.42 * Math.sin(stride);
      rightLegPivot.rotation.x = 0.42 * Math.sin(stride + Math.PI);
      leftLegPivot.position.y = 0.028 * Math.max(0, -Math.cos(stride));
      rightLegPivot.position.y = 0.028 * Math.max(0, -Math.cos(stride + Math.PI));
      hipPivot.position.y = baseHipY + 0.02 * Math.abs(Math.sin(stride));
      hipPivot.rotation.z = Math.sin(stride) * 0.07;
    } else {
      hipPivot.position.y = baseHipY - 0.04 * bend + 0.005 * breathe;
    }
    return;
  }

  // --- LAYER 1: SPECIES LOCOMOTION GAIT ---
  const moving = input.moving;
  const weight = moving ? 1 : 0;
  const strideLen =
    traits.species === "hedgehog"
      ? 0.2
      : traits.species === "badger"
        ? 0.28
        : 0.24;
  const stride = (input.distance / strideLen) * Math.PI * traits.cadenceScale;
  const slopePitch = -Math.atan(input.slope) * 0.38;

  if (traits.species === "rabbit") {
    // Lively springy Beatrix Potter hop-stride!
    const hop = Math.abs(Math.sin(stride));
    hipPivot.position.y =
      baseHipY + 0.005 * breathe + hop * 0.056 * traits.bounceScale * weight;
    torsoPivot.rotation.x = (0.08 + hop * 0.08) * weight;
    leftLegPivot.rotation.x = Math.sin(stride) * 0.56 * weight + slopePitch;
    rightLegPivot.rotation.x = Math.sin(stride + Math.PI) * 0.56 * weight + slopePitch;
    leftLegPivot.position.y = Math.max(0, -Math.cos(stride)) * 0.036 * weight;
    rightLegPivot.position.y = Math.max(0, -Math.cos(stride + Math.PI)) * 0.036 * weight;
    // Expressive ear lag & flop during each hop
    const earFlop = -0.22 * hop * weight;
    leftEarPivot.rotation.x += earFlop;
    rightEarPivot.rotation.x += earFlop * 0.85;
    tailPivot.rotation.x = Math.sin(stride * 2) * 0.16 * weight;
  } else if (traits.species === "hedgehog") {
    // Cozy Mrs. Tiggy-Winkle side-to-side waddle
    const step = Math.sin(stride);
    hipPivot.position.y =
      baseHipY + 0.004 * breathe + Math.abs(step) * 0.018 * traits.bounceScale * weight;
    hipPivot.rotation.z = step * 0.11 * traits.bounceScale * weight;
    torsoPivot.rotation.x = (role === "carter" ? 0.14 : 0.05) * weight;
    leftLegPivot.rotation.x = step * 0.36 * weight + slopePitch;
    rightLegPivot.rotation.x = -step * 0.36 * weight + slopePitch;
    leftLegPivot.position.y = Math.max(0, -Math.cos(stride)) * 0.022 * weight;
    rightLegPivot.position.y = Math.max(0, Math.cos(stride)) * 0.022 * weight;
  } else if (traits.species === "badger") {
    // Broad, deliberate Redwall warden stride
    const step = Math.sin(stride);
    hipPivot.position.y =
      baseHipY + 0.005 * breathe + Math.abs(step) * 0.016 * weight;
    hipPivot.rotation.z = step * 0.055 * weight;
    torsoPivot.rotation.x = 0.04 * weight;
    leftLegPivot.rotation.x = step * 0.38 * weight + slopePitch;
    rightLegPivot.rotation.x = -step * 0.38 * weight + slopePitch;
    leftLegPivot.position.y = Math.max(0, -Math.cos(stride)) * 0.024 * weight;
    rightLegPivot.position.y = Math.max(0, Math.cos(stride)) * 0.024 * weight;
    tailPivot.rotation.y = step * 0.1 * weight;
  } else {
    // Otter nimble lope + signature horizontal rudder-tail counterbalance
    const step = Math.sin(stride);
    hipPivot.position.y =
      baseHipY + 0.005 * breathe + Math.abs(step) * 0.028 * traits.bounceScale * weight;
    torsoPivot.rotation.x = 0.11 * weight;
    leftLegPivot.rotation.x = step * 0.48 * weight + slopePitch;
    rightLegPivot.rotation.x = -step * 0.48 * weight + slopePitch;
    leftLegPivot.position.y = Math.max(0, -Math.cos(stride)) * 0.03 * weight;
    rightLegPivot.position.y = Math.max(0, Math.cos(stride)) * 0.03 * weight;
    tailPivot.rotation.y = Math.sin(stride - 0.6) * 0.32 * weight + Math.sin(t * 1.4 + phase) * 0.08 * (1 - weight);
    tailPivot.rotation.x = 0.08 * weight;
  }

  // --- LAYER 2: UPPER-BODY ACTIVITY POSE ---
  const armSwing = Math.sin(stride) * 0.42 * weight;
  leftArmPivot.rotation.x = -armSwing;
  rightArmPivot.rotation.x = armSwing;

  if (role === "carter" && wheelbarrowWheel) {
    // Pushing wooden harvest wheelbarrow with both paws
    leftArmPivot.rotation.x = -0.78;
    rightArmPivot.rotation.x = -0.78;
    leftArmPivot.rotation.z = 0.14;
    rightArmPivot.rotation.z = -0.14;
    wheelbarrowWheel.rotation.x = input.distance / 0.145;
  } else if (role === "vendor") {
    // Friendly market stallholder leaning & handing over produce
    hipPivot.position.y = baseHipY + Math.abs(Math.sin(t * 1.5 + phase)) * 0.01;
    torsoPivot.rotation.x = 0.12 * reach + 0.04 * Math.sin(t * 1.1 + phase);
    leftArmPivot.rotation.x = -0.45 - 0.42 * reach;
    rightArmPivot.rotation.x = -0.45 - 0.42 * reach;
    headPivot.rotation.y = 0.24 * Math.sin(t * 0.9 + phase) * (1 - reach);
    headPivot.rotation.x = 0.18 * reach;
  } else if (input.activity === "handoff" || reach > 0.01) {
    torsoPivot.rotation.x += 0.14 * reach;
    leftArmPivot.rotation.x = -0.72 * (0.5 + 0.5 * reach);
    rightArmPivot.rotation.x = -0.72 * (0.5 + 0.5 * reach);
    headPivot.rotation.x += 0.15 * reach;
  } else if (input.activity === "carry" && basket?.visible) {
    // Cradling wicker bread & berry basket in front
    leftArmPivot.rotation.x = -0.68 + Math.sin(stride) * 0.05 * weight;
    rightArmPivot.rotation.x = -0.68 - Math.sin(stride) * 0.05 * weight;
    leftArmPivot.rotation.z = 0.18;
    rightArmPivot.rotation.z = -0.18;
  } else if (input.activity === "chat") {
    // Expressive neighbor chat on the cobblestone lane!
    const talk = Math.sin(t * 4.4 + phase);
    headPivot.rotation.x = 0.08 * Math.sin(t * 3.1 + phase);
    headPivot.rotation.y = 0.14 * Math.sin(t * 1.3 + phase);
    rightArmPivot.rotation.x = -0.58 + 0.26 * talk;
    rightArmPivot.rotation.z = -0.12 - 0.08 * talk;
    leftArmPivot.rotation.x = -0.25 - 0.14 * talk;
    if (traits.species === "rabbit") {
      leftEarPivot.rotation.x += 0.1 * Math.abs(talk);
      rightEarPivot.rotation.x += 0.1 * Math.abs(talk);
    }
  } else if (input.activity === "repair") {
    // Rhythmic wooden mallet tap
    const tap = Math.sin(t * 7.5 + phase);
    torsoPivot.rotation.x += 0.18;
    rightArmPivot.rotation.x = -0.85 + Math.max(0, tap) * 0.65;
    leftArmPivot.rotation.x = -0.45;
  } else if (input.activity === "ward" || lanternStaff) {
    // Badger / dusk warden carrying crooked lantern staff
    const raise = input.dusk ? 0.32 : 0.08;
    rightArmPivot.rotation.x = -0.65 - raise + Math.sin(stride - 0.4) * 0.12 * weight;
    rightArmPivot.rotation.z = -0.08;
    if (lanternStaff) {
      lanternStaff.rotation.x = 0.25 + raise * 0.4 + Math.sin(stride - 0.5) * 0.1 * weight;
      lanternStaff.rotation.z = Math.cos(t * 1.9 + phase) * 0.05;
    }
  }

  // --- LAYER 3: PERSONALITY & PROCEDURAL SECONDARY LIFE ---
  const curiousLook = periodicPulse(t, phase, traits.quirkPeriod * 1.4, 1.2);
  const lookAmp =
    traits.personality === "curious"
      ? 0.34
      : traits.personality === "cautious" && input.dusk
        ? 0.3
        : 0.16;

  if (input.activity !== "chat" && role !== "vendor") {
    headPivot.rotation.y += moving
      ? Math.sin(t * 1.15 + phase) * 0.09 + curiousLook * lookAmp * 0.4
      : Math.sin(t * 1.2 + phase) * lookAmp;
    headPivot.rotation.x += moving
      ? 0.03 * breathe
      : 0.05 * Math.sin(t * 2.4 + phase) + 0.03 * breathe;
  }

  // Lantern warm glow scales up at Dusk with subtle organic flicker
  if (lanternLight) {
    const flicker = 0.94 + 0.06 * Math.sin(t * 8.2 + phase);
    lanternLight.intensity = (input.dusk ? 1.45 : 0.45) * flicker;
  }
}
