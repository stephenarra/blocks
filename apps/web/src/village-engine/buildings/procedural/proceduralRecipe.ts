/**
 * Pure procedural building recipes — massing volumes, style tokens and part
 * sockets. No Three.js: shared by authoring plans, layout evolution and the
 * live mesh composer (`proceduralCompose.ts`, planned).
 *
 * Design reference: docs/village/PLAN_PROCEDURAL_CRAFT.md
 */

/** Axis-aligned mass in building-local meters (Y up). */
export interface MassingBox {
  readonly x0: number;
  readonly y0: number;
  readonly z0: number;
  readonly x1: number;
  readonly y1: number;
  readonly z1: number;
}

export const PROCEDURAL_BUILDING_STYLES = [
  "harbor-cottage",
  "harbor-shed",
  "civic-timber",
  "civic-stone",
  "harbor-slip",
] as const;

export type ProceduralBuildingStyleId =
  (typeof PROCEDURAL_BUILDING_STYLES)[number];

/** Maps to `parts.ts` mount functions in proceduralCompose. */
export const PART_SOCKET_KINDS = [
  "corner-quoins",
  "arched-door",
  "leaded-window",
  "half-timber",
  "chimney",
  "lean-porch",
  "dry-stone-wall",
] as const;

export type PartSocketKind = (typeof PART_SOCKET_KINDS)[number];

export type PartSocketFace =
  | "front"
  | "back"
  | "left"
  | "right"
  | "top"
  | "ridge";

export interface PartSocket {
  readonly kind: PartSocketKind;
  /** Normal-facing outward from the massing shell. */
  readonly face: PartSocketFace;
  /** Horizontal center along the face (meters, building-local). */
  readonly u: number;
  /** Vertical center on the face (meters from ground). */
  readonly v: number;
  /** Optional massing box index this socket anchors to. */
  readonly boxIndex?: number;
}

export type HousingTierDelta = "lodge" | "inn";

export type TradeTierDelta = 1 | 2 | 3;

export type RoofPrimitiveId =
  | "gable"
  | "shed"
  | "flat-cap"
  | "conical"
  | "tower-ring";

export const ROOF_PRIMITIVE_IDS: readonly RoofPrimitiveId[] = [
  "gable",
  "shed",
  "flat-cap",
  "conical",
  "tower-ring",
];

export interface RecipeTierDelta {
  readonly tier: HousingTierDelta | TradeTierDelta;
  /** Extra massing boxes appended for this tier. */
  readonly addBoxes?: readonly MassingBox[];
  /** Socket ids (by kind+face+u) enabled only for this tier. */
  readonly enableSockets?: readonly string[];
  readonly scale?: { readonly x?: number; readonly z?: number };
}

export interface BuildingRecipe {
  readonly id: string;
  readonly style: ProceduralBuildingStyleId;
  readonly roofPrimitive?: RoofPrimitiveId;
  readonly boxes: readonly MassingBox[];
  readonly sockets: readonly PartSocket[];
  readonly tierDeltas?: readonly RecipeTierDelta[];
  /** Tags reserved volumes so detail does not overlap (doors, windows, …). */
  readonly reservations?: readonly {
    readonly box: MassingBox;
    readonly tag: string;
  }[];
}

export function massingBox(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number
): MassingBox {
  return {
    x0: Math.min(x0, x1),
    y0: Math.min(y0, y1),
    z0: Math.min(z0, z1),
    x1: Math.max(x0, x1),
    y1: Math.max(y0, y1),
    z1: Math.max(z0, z1),
  };
}

export interface MassingGrid {
  readonly boxes: readonly MassingBox[];
  readonly reservations: readonly { readonly min: MassingBox; readonly tag: string }[];
}

export function createMassingGrid(recipe: BuildingRecipe): MassingGrid {
  return {
    boxes: recipe.boxes,
    reservations: (recipe.reservations ?? []).map((entry) => ({
      min: entry.box,
      tag: entry.tag,
    })),
  };
}

function boxesOverlap(a: MassingBox, b: MassingBox, epsilon = 1e-4): boolean {
  return (
    a.x0 < b.x1 - epsilon &&
    a.x1 > b.x0 + epsilon &&
    a.y0 < b.y1 - epsilon &&
    a.y1 > b.y0 + epsilon &&
    a.z0 < b.z1 - epsilon &&
    a.z1 > b.z0 + epsilon
  );
}

export function massingFootprint(
  boxes: readonly MassingBox[]
): { width: number; depth: number; height: number } {
  if (boxes.length === 0) {
    return { width: 0, depth: 0, height: 0 };
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (const box of boxes) {
    x0 = Math.min(x0, box.x0);
    y0 = Math.min(y0, box.y0);
    z0 = Math.min(z0, box.z0);
    x1 = Math.max(x1, box.x1);
    y1 = Math.max(y1, box.y1);
    z1 = Math.max(z1, box.z1);
  }
  return { width: x1 - x0, depth: z1 - z0, height: y1 - y0 };
}

/**
 * Returns false if a candidate detail box intersects solid massing or a
 * reserved tag (optionally ignoring tags in `ignoreTags`).
 */
export function canPlaceDetail(
  grid: MassingGrid,
  candidate: MassingBox,
  ignoreTags: readonly string[] = []
): boolean {
  for (const solid of grid.boxes) {
    if (boxesOverlap(candidate, solid)) {
      return false;
    }
  }
  for (const reserved of grid.reservations) {
    if (ignoreTags.includes(reserved.tag)) continue;
    if (boxesOverlap(candidate, reserved.min)) {
      return false;
    }
  }
  return true;
}

export function socketKey(socket: PartSocket): string {
  return `${socket.kind}:${socket.face}:${socket.u.toFixed(3)}`;
}

export function recipeForTier(
  recipe: BuildingRecipe,
  tier: "cottage" | HousingTierDelta | TradeTierDelta
): BuildingRecipe {
  if (tier === "cottage" || !recipe.tierDeltas?.length) {
    return recipe;
  }
  const delta = recipe.tierDeltas.find((entry) => entry.tier === tier);
  if (!delta) return recipe;
  const scaleX = delta.scale?.x ?? 1;
  const scaleZ = delta.scale?.z ?? 1;
  const scaleBox = (box: MassingBox): MassingBox =>
    scaleX === 1 && scaleZ === 1
      ? box
      : massingBox(
          box.x0 * scaleX,
          box.y0,
          box.z0 * scaleZ,
          box.x1 * scaleX,
          box.y1,
          box.z1 * scaleZ
        );
  const boxes = [
    ...recipe.boxes.map(scaleBox),
    ...(delta.addBoxes ?? []),
  ];
  return {
    ...recipe,
    boxes,
  };
}

export function validateBuildingRecipe(recipe: BuildingRecipe): string[] {
  const errors: string[] = [];
  if (!recipe.id.trim()) errors.push("recipe id is required");
  if (!PROCEDURAL_BUILDING_STYLES.includes(recipe.style)) {
    errors.push(`unknown style ${recipe.style}`);
  }
  if (
    recipe.roofPrimitive !== undefined &&
    !(ROOF_PRIMITIVE_IDS as readonly string[]).includes(recipe.roofPrimitive)
  ) {
    errors.push(`unknown roof primitive ${recipe.roofPrimitive}`);
  }
  if (recipe.boxes.length === 0) {
    errors.push("at least one massing box is required");
  }
  for (const [index, box] of recipe.boxes.entries()) {
    if (box.y1 <= box.y0) {
      errors.push(`box ${index} has non-positive height`);
    }
    const spanX = box.x1 - box.x0;
    const spanZ = box.z1 - box.z0;
    if (spanX <= 0 || spanZ <= 0) {
      errors.push(`box ${index} has non-positive footprint`);
    }
  }
  for (const [index, socket] of recipe.sockets.entries()) {
    if (!PART_SOCKET_KINDS.includes(socket.kind)) {
      errors.push(`socket ${index} has unknown kind ${socket.kind}`);
    }
    if (
      socket.boxIndex !== undefined &&
      (socket.boxIndex < 0 || socket.boxIndex >= recipe.boxes.length)
    ) {
      errors.push(`socket ${index} boxIndex out of range`);
    }
  }
  const grid = createMassingGrid(recipe);
  for (const [index, socket] of recipe.sockets.entries()) {
    if (socket.kind !== "chimney" && socket.kind !== "lean-porch") continue;
    const probe = massingBox(socket.u - 0.2, socket.v, -0.2, socket.u + 0.2, socket.v + 0.5, 0.2);
    if (!canPlaceDetail(grid, probe, ["chimney", "porch"])) {
      errors.push(`socket ${index} (${socketKey(socket)}) overlaps massing or reservation`);
    }
  }
  return errors;
}

export const HARBOR_WORKSHOP_RECIPE: BuildingRecipe = {
  id: "harbor-workshop",
  style: "civic-timber",
  roofPrimitive: "shed",
  boxes: [
    massingBox(-0.43, 0, -0.38, 0.43, 0.1, 0.38),
    massingBox(-0.36, 0.1, -0.35, 0.36, 0.76, 0.35),
  ],
  sockets: [
    { kind: "corner-quoins", face: "front", u: 0, v: 0.38 },
    { kind: "half-timber", face: "front", u: 0, v: 0.62, boxIndex: 1 },
    { kind: "arched-door", face: "back", u: 0, v: 0.34 },
    { kind: "leaded-window", face: "front", u: 0.24, v: 0.55 },
    { kind: "leaded-window", face: "left", u: 0, v: 0.52 },
    { kind: "leaded-window", face: "right", u: 0, v: 0.5 },
  ],
  reservations: [
    { box: massingBox(-0.1, 0.1, -0.33, 0.1, 0.52, -0.28), tag: "door" },
  ],
};

export const HARBOR_BOATHOUSE_RECIPE: BuildingRecipe = {
  id: "harbor-boathouse",
  style: "harbor-slip",
  roofPrimitive: "shed",
  boxes: [massingBox(-0.43, 0, -0.39, 0.43, 0.76, 0.39)],
  sockets: [
    { kind: "corner-quoins", face: "front", u: 0, v: 0.4 },
    { kind: "half-timber", face: "front", u: 0, v: 0.6 },
    { kind: "arched-door", face: "front", u: 0, v: 0.3 },
    { kind: "leaded-window", face: "back", u: 0, v: 0.52 },
    { kind: "leaded-window", face: "left", u: 0.04, v: 0.5 },
    { kind: "leaded-window", face: "right", u: -0.02, v: 0.48 },
  ],
  reservations: [
    { box: massingBox(-0.12, 0.1, 0.26, 0.12, 0.45, 0.36), tag: "door" },
  ],
};

export const HARBOR_MILL_RECIPE: BuildingRecipe = {
  id: "harbor-mill",
  style: "civic-stone",
  roofPrimitive: "tower-ring",
  boxes: [massingBox(-0.29, 0, -0.29, 0.29, 1.33, 0.29)],
  sockets: [
    { kind: "arched-door", face: "front", u: 0, v: 0.34 },
    { kind: "leaded-window", face: "front", u: 0, v: 0.76 },
    { kind: "leaded-window", face: "right", u: 0.02, v: 0.84 },
  ],
  reservations: [
    { box: massingBox(-0.1, 0.1, 0.24, 0.1, 0.52, 0.32), tag: "door" },
  ],
};

export const HARBOR_SMOKEHOUSE_RECIPE: BuildingRecipe = {
  id: "harbor-smokehouse",
  style: "civic-timber",
  roofPrimitive: "flat-cap",
  boxes: [massingBox(-0.46, 0, -0.36, 0.46, 0.4, 0.36)],
  sockets: [
    { kind: "corner-quoins", face: "front", u: 0, v: 0.28 },
    { kind: "half-timber", face: "front", u: 0, v: 0.32 },
    { kind: "arched-door", face: "front", u: -0.18, v: 0.3 },
    { kind: "leaded-window", face: "right", u: 0, v: 0.32 },
  ],
};

export const HARBOR_KILN_RECIPE: BuildingRecipe = {
  id: "harbor-kiln",
  style: "civic-stone",
  roofPrimitive: "conical",
  boxes: [massingBox(-0.21, 0, -0.21, 0.21, 0.8, 0.21)],
  sockets: [{ kind: "arched-door", face: "front", u: 0, v: 0.3 }],
};

export const HARBOR_BAKERY_RECIPE: BuildingRecipe = {
  id: "harbor-bakery",
  style: "harbor-cottage",
  roofPrimitive: "gable",
  boxes: [massingBox(-0.35, 0, -0.31, 0.35, 0.58, 0.31)],
  sockets: [
    { kind: "corner-quoins", face: "front", u: 0, v: 0.34 },
    { kind: "half-timber", face: "front", u: 0, v: 0.5 },
    { kind: "arched-door", face: "front", u: -0.15, v: 0.32 },
    { kind: "leaded-window", face: "front", u: 0.16, v: 0.42 },
    { kind: "leaded-window", face: "left", u: 0.02, v: 0.42 },
    { kind: "leaded-window", face: "right", u: -0.02, v: 0.44 },
  ],
};

export const HARBOR_TOWER_RECIPE: BuildingRecipe = {
  id: "harbor-tower",
  style: "civic-stone",
  roofPrimitive: "tower-ring",
  boxes: [massingBox(-0.26, 0, -0.26, 0.26, 2.2, 0.26)],
  sockets: [
    { kind: "arched-door", face: "front", u: 0, v: 0.36 },
    { kind: "leaded-window", face: "front", u: 0, v: 1.08 },
    { kind: "leaded-window", face: "right", u: 0, v: 0.86 },
    { kind: "leaded-window", face: "left", u: 0, v: 1.42 },
  ],
};

export const PROCEDURAL_CIVIC_RECIPES = [
  HARBOR_WORKSHOP_RECIPE,
  HARBOR_BOATHOUSE_RECIPE,
  HARBOR_MILL_RECIPE,
  HARBOR_SMOKEHOUSE_RECIPE,
  HARBOR_KILN_RECIPE,
] as const;