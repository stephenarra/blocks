import type { VillageCharacterId } from "./characterRegistry";
import { evaluatePaintedCanvas } from "./paintedCanvas";
import { hasBrookBridgeCrossing } from "./paleFog";
import type { VillageWorld } from "./schema";

export type Chapter1ActNumber = 1 | 2 | 3 | 4;

export interface Chapter1ActState {
  act: Chapter1ActNumber;
  title: string;
  story: string;
  goal: string;
  discovery: string;
  visibleCast: readonly VillageCharacterId[];
  bridgeBuilt: boolean;
}

const ACT_1_CAST: readonly VillageCharacterId[] = Object.freeze([
  "oren",
  "clara",
  "finch",
  "pip",
]);
const ACT_2_CAST: readonly VillageCharacterId[] = Object.freeze([
  ...ACT_1_CAST,
  "milo",
  "wren",
]);
const ACT_3_CAST: readonly VillageCharacterId[] = Object.freeze([
  ...ACT_2_CAST,
  "rook",
]);

/**
 * Paces Chapter 1 into four storybook beats from the live glade:
 * a warm shelter for the family, the lantern path to the river, the otters
 * and Rook by the water, and the bridge that brings everyone into color.
 * Pure and deterministic from `world.buildings`, the painted canvas, and the
 * brook crossing.
 */
export function evaluateChapter1Act(world: VillageWorld): Chapter1ActState {
  const buildings = Object.values(world.buildings);
  const hasCottage = buildings.some((building) => building.kind === "cottage");
  const canvas = evaluatePaintedCanvas(world);
  const riverReached = canvas.riverReached;
  const hasBridge = hasBrookBridgeCrossing(world);

  if (!hasCottage && !hasBridge) {
    return {
      act: 1,
      title: "Part 1 · A Warm Shelter",
      story:
        "A pale fog washed the color from the valley and carried Father away. Mama Clara, Grandpa Oren, Finch, and little Pip are cold on the last green hill.",
      goal: "Paint a Warm Shelter so the family can rest.",
      discovery: "The fog fades lonely places, but being together holds color.",
      visibleCast: ACT_1_CAST,
      bridgeBuilt: false,
    };
  }

  if (hasCottage && !riverReached && !hasBridge) {
    return {
      act: 2,
      title: "Part 2 · The Way to the Water",
      story:
        "Warm light spills from the doorway and the children sigh with relief. Grandpa Oren holds up Father's compass — it points toward the blue river line, hidden in the white paper.",
      goal: "Paint a Lantern Path toward the blue river line.",
      discovery:
        "Every painted stone pushes the white paper back and wakes the grass.",
      visibleCast: ACT_1_CAST,
      bridgeBuilt: false,
    };
  }

  if (hasCottage && riverReached && !hasBridge) {
    return {
      act: 3,
      title: "Part 3 · Friends on the River",
      story:
        "As your color touches the water, the river wakes up! Two friendly otters — Milo and Wren — pop from the reeds and point across the stream to a quiet fox standing in faded ink.",
      goal:
        "Paint a Stone Bridge across the river to bring Rook into color.",
      discovery: "Across the water, Rook saw Father's lantern glowing upriver.",
      visibleCast: ACT_3_CAST,
      bridgeBuilt: false,
    };
  }

  return {
    act: 4,
    title: "Together in Color",
    story:
      "Magic! The moment the bridge touches the far shore, Rook blooms into full color and little Pip runs across to greet him. Together, they are ready to follow the river and find Father.",
    goal:
      "Keep painting your cozy glade, or open your Journal to turn the page!",
    discovery:
      "Every bridge and warm hearth pushes the fog a little further back.",
    visibleCast: ACT_3_CAST,
    bridgeBuilt: true,
  };
}
