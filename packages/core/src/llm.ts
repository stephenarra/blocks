import { listBehaviorDefinitions, type BehaviorInstance } from "./behaviors";
import {
  areSolidsFaceAdjacent,
  PROPORTION_PRESETS,
  PROPORTION_QUANTUM,
  resolveSolid,
} from "./proportion";
import { listDecalDefinitions, type DecalId } from "./decals";
import { MATERIAL_LIST, type MaterialId } from "./materials";
import {
  CURATED_PALETTES,
  getPaletteFamily,
  type PaletteFamilyId,
  type PaletteSwatch,
} from "./palettes";
import { analyzePhysicsCoach, type PhysicsCoachReport } from "./modes/coach";
import {
  analyzeContraption,
  type ContraptionDiagnostics,
} from "./modes/provingGround";
import {
  getPartDefinition,
  isZeroRotation,
  listPartDefinitions,
  type PartCategory,
  type QuarterTurn,
} from "./parts";
import {
  DEFAULT_LAYER_ID,
  isUnitScale,
  type Bounds3,
  type Part,
  type PhysicsMode,
  type Position,
  type Scale3,
  type SceneState,
  type Transform,
  type Wire,
  type WorldBounds,
  type WorkspaceMode,
} from "./schema";
import { analyzeShipDiagnostics, type ShipDiagnostics } from "./sockets";
import { getOrderedLayers, getPartIdsInBounds } from "./spatial";
import { listStampDefinitions } from "./stamps";

export const DEFAULT_LLM_MAX_PARTS = 250;
export const DEFAULT_QUERY_BOUNDS_MAX_PARTS = 500;
export const DEFAULT_LLM_MAX_WIRES = 100;

export interface CompactPart {
  id: string;
  pos: Position;
  kind: string;
  color: string;
  mat: MaterialId;
  rot?: QuarterTurn;
  scale?: Scale3;
  layer: string;
  label?: string;
  decal?: DecalId;
  behaviors?: BehaviorInstance[];
}

export interface LLMLayerSummary {
  id: string;
  name: string;
  visible: boolean;
  partCount: number;
}

export interface LLMPaletteEntry {
  kind: string;
  color: string;
  material: MaterialId;
  count: number;
}

export interface LLMAssemblySummary {
  id: string;
  name: string;
  physicsMode: PhysicsMode;
  transform: Transform;
  partCount: number;
  ownerId?: string;
  tags?: string[];
  behaviors?: BehaviorInstance[];
}

export interface LLMSceneSummary {
  version: number;
  workspaceMode: WorkspaceMode;
  environmentId?: string;
  bounds: WorldBounds;
  stats: {
    totalParts: number;
    visibleParts: number;
    totalWires: number;
    totalAssemblies: number;
    totalLayers: number;
    occupiedBounds: Bounds3 | null;
  };
  layers: LLMLayerSummary[];
  palette: LLMPaletteEntry[];
  wires: Wire[];
  assemblies: LLMAssemblySummary[];
  parts?: CompactPart[];
  partsIncluded: number;
  partsTruncated: boolean;
  hint?: string;
}

export interface EncodeSceneForLLMOptions {
  includeParts?: "auto" | "all" | "none";
  maxParts?: number;
  layer?: string;
}

export interface QuerySceneBoundsOptions {
  visibleOnly?: boolean;
  maxParts?: number;
}

export interface QuerySceneBoundsResult {
  bounds: Bounds3;
  totalMatched: number;
  truncated: boolean;
  parts: CompactPart[];
  wires: Wire[];
}

export interface FloatingPartSample {
  id: string;
  pos: Position;
  kind: string;
}

export interface StructuralDiagnostics {
  visiblePartCount: number;
  hiddenPartCount: number;
  groundedPartCount: number;
  floatingPartCount: number;
  componentCount: number;
  floatingComponentCount: number;
  floatingSample: FloatingPartSample[];
  floatingSampleTruncated: boolean;
}

export interface CompactShipDiagnostics extends ShipDiagnostics {
  detachedCount: number;
  detachedIdsTruncated: boolean;
}

export interface SceneDiagnosticsReport {
  totalParts: number;
  totalWires: number;
  totalLayers: number;
  occupiedBounds: Bounds3 | null;
  structural: StructuralDiagnostics;
  vehicleDiagnosticsApplicable: boolean;
  ship?: CompactShipDiagnostics;
  contraption?: ContraptionDiagnostics;
  coach?: PhysicsCoachReport;
}

export interface DescribeCatalogOptions {
  category?: PartCategory;
  includeStamps?: boolean;
  includeDecals?: boolean;
  includeBehaviors?: boolean;
}

export const toCompactPart = (id: string, part: Part): CompactPart => {
  const compact: CompactPart = {
    id,
    pos: [part.position[0], part.position[1], part.position[2]],
    kind: part.kind,
    color: part.color,
    mat: part.material,
    layer: part.layer,
  };

  if (!isZeroRotation(part.rotation)) {
    compact.rot = [part.rotation[0], part.rotation[1], part.rotation[2]];
  }
  if (part.scale && !isUnitScale(part.scale)) {
    compact.scale = [part.scale[0], part.scale[1], part.scale[2]];
  }
  if (part.label) {
    compact.label = part.label;
  }
  if (part.decal) {
    compact.decal = part.decal;
  }
  if (part.behaviors && part.behaviors.length > 0) {
    compact.behaviors = part.behaviors.map((b) => ({ ...b }));
  }

  return compact;
};

export const computeOccupiedBounds = (
  parts: Readonly<Record<string, Part>>
): Bounds3 | null => {
  let initialized = false;
  let minX = 0;
  let minY = 0;
  let minZ = 0;
  let maxX = 0;
  let maxY = 0;
  let maxZ = 0;

  for (const part of Object.values(parts)) {
    if (!part || !Array.isArray(part.position)) continue;
    const [x, y, z] = part.position;
    if (!initialized) {
      minX = maxX = x;
      minY = maxY = y;
      minZ = maxZ = z;
      initialized = true;
    } else {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
  }

  return initialized
    ? {
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
      }
    : null;
};

export const encodeSceneForLLM = (
  state: SceneState,
  options: EncodeSceneForLLMOptions = {}
): LLMSceneSummary => {
  const includeParts = options.includeParts ?? "auto";
  const maxParts = Math.max(0, options.maxParts ?? DEFAULT_LLM_MAX_PARTS);

  const allEntries = Object.entries(state.parts);
  const layerCounts = new Map<string, number>();
  let visibleParts = 0;

  for (const [, part] of allEntries) {
    if (!part) continue;
    layerCounts.set(part.layer, (layerCounts.get(part.layer) ?? 0) + 1);
    if (state.layers[part.layer]?.visible) {
      visibleParts += 1;
    }
  }

  const orderedLayers = getOrderedLayers(state);
  const layers: LLMLayerSummary[] = orderedLayers.map((layer) => ({
    id: layer.id,
    name: layer.name,
    visible: layer.visible,
    partCount: layerCounts.get(layer.id) ?? 0,
  }));

  const filteredEntries = options.layer
    ? allEntries.filter(([, part]) => part?.layer === options.layer)
    : allEntries;

  const paletteMap = new Map<string, LLMPaletteEntry>();
  for (const [, part] of filteredEntries) {
    if (!part) continue;
    const key = `${part.kind}|${part.color}|${part.material}`;
    const existing = paletteMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      paletteMap.set(key, {
        kind: part.kind,
        color: part.color,
        material: part.material,
        count: 1,
      });
    }
  }
  const palette = Array.from(paletteMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  const allWires = Object.values(state.wires ?? {});
  const wires = allWires.slice(0, DEFAULT_LLM_MAX_WIRES);

  const assemblies: LLMAssemblySummary[] = Object.values(
    state.assemblies ?? {}
  ).map((asm) => ({
    id: asm.id,
    name: asm.name,
    physicsMode: asm.physicsMode,
    transform: asm.transform,
    partCount: Object.keys(asm.parts ?? {}).length,
    ...(asm.ownerId ? { ownerId: asm.ownerId } : {}),
    ...(asm.tags && asm.tags.length > 0 ? { tags: [...asm.tags] } : {}),
    ...(asm.behaviors && asm.behaviors.length > 0
      ? { behaviors: asm.behaviors.map((b) => ({ ...b })) }
      : {}),
  }));

  let parts: CompactPart[] | undefined;
  let partsIncluded = 0;
  let partsTruncated = false;
  let hint: string | undefined;

  if (includeParts === "none") {
    partsTruncated = filteredEntries.length > 0;
    if (partsTruncated) {
      hint =
        'Part list omitted (`includeParts: "none"`). Use `query_bounds` or `includeParts: "all"` / `layer` to inspect parts.';
    }
  } else if (includeParts === "all") {
    parts = filteredEntries.map(([id, part]) => toCompactPart(id, part));
    partsIncluded = parts.length;
  } else {
    if (filteredEntries.length <= maxParts) {
      parts = filteredEntries.map(([id, part]) => toCompactPart(id, part));
      partsIncluded = parts.length;
    } else {
      partsTruncated = true;
      hint = `Scene has ${filteredEntries.length} parts (>${maxParts} auto limit). Use \`query_bounds\` for a region, filter by \`layer\`, or pass \`includeParts: "all"\`.`;
    }
  }

  return {
    version: state.version,
    workspaceMode: state.workspaceMode ?? "lab",
    ...(state.environmentId ? { environmentId: state.environmentId } : {}),
    bounds: state.bounds,
    stats: {
      totalParts: allEntries.length,
      visibleParts,
      totalWires: allWires.length,
      totalAssemblies: assemblies.length,
      totalLayers: layers.length,
      occupiedBounds: computeOccupiedBounds(state.parts),
    },
    layers,
    palette,
    wires,
    assemblies,
    ...(parts !== undefined ? { parts } : {}),
    partsIncluded,
    partsTruncated,
    ...(hint ? { hint } : {}),
  };
};

export const querySceneBounds = (
  state: SceneState,
  bounds: Bounds3,
  options: QuerySceneBoundsOptions = {}
): QuerySceneBoundsResult => {
  const visibleOnly = options.visibleOnly ?? true;
  const maxParts = Math.max(
    1,
    options.maxParts ?? DEFAULT_QUERY_BOUNDS_MAX_PARTS
  );

  const matchedIds = getPartIdsInBounds(state, bounds, { visibleOnly });
  const matchedIdSet = new Set(matchedIds);
  const slicedIds = matchedIds.slice(0, maxParts);
  const parts: CompactPart[] = [];

  for (const id of slicedIds) {
    const part = state.parts[id];
    if (part) {
      parts.push(toCompactPart(id, part));
    }
  }

  const wires = Object.values(state.wires ?? {}).filter(
    (wire) =>
      matchedIdSet.has(wire.fromPartId) || matchedIdSet.has(wire.toPartId)
  );

  return {
    bounds,
    totalMatched: matchedIds.length,
    truncated: matchedIds.length > maxParts,
    parts,
    wires,
  };
};

const swatchNamed = (
  familyId: PaletteFamilyId,
  name: string
): PaletteSwatch => {
  const swatch = getPaletteFamily(familyId).swatches.find(
    (entry) => entry.name === name
  );
  if (!swatch) {
    throw new Error(`Missing ${familyId} palette swatch "${name}"`);
  }
  return swatch;
};

const EXAMPLE_TOY_GROUND = swatchNamed("toy", "Sky Slate");
const EXAMPLE_PLASTER_ROOF = swatchNamed("plaster", "Terracotta Roof");
const EXAMPLE_TOY_CORAL = swatchNamed("toy", "Coral Red");

export const describeCatalogForLLM = (options: DescribeCatalogOptions = {}) => {
  const partDefs = listPartDefinitions();
  const partKindsByCategory: Record<
    PartCategory,
    Array<{
      kind: string;
      label: string;
      specialPorts?: string[];
      defaultBehaviors?: string[];
    }>
  > = {
    shape: [],
    functional: [],
    circuit: [],
    decor: [],
  };

  for (const def of partDefs) {
    if (options.category && def.category !== options.category) continue;
    const specialPorts = (def.ports ?? [])
      .filter((p) => p.kind !== "structural")
      .map((p) => `${p.id}:${p.kind}`);
    partKindsByCategory[def.category].push({
      kind: def.kind,
      label: def.label,
      ...(specialPorts.length > 0 ? { specialPorts } : {}),
      ...(def.defaultBehaviors && def.defaultBehaviors.length > 0
        ? { defaultBehaviors: def.defaultBehaviors.map((b) => b.type) }
        : {}),
    });
  }

  const materials = MATERIAL_LIST.map((m) => ({
    id: m.id,
    label: m.label,
    ...(m.transparent ? { transparent: true } : {}),
    ...(m.emissiveIntensity ? { emissiveIntensity: m.emissiveIntensity } : {}),
  }));

  const includeDecals = options.includeDecals ?? !options.category;
  const includeBehaviors = options.includeBehaviors ?? !options.category;
  const includeStamps = options.includeStamps ?? !options.category;

  const decals = includeDecals
    ? listDecalDefinitions().map((d) => ({
        id: d.id,
        label: d.label,
        category: d.category,
      }))
    : [];

  const behaviors = includeBehaviors
    ? listBehaviorDefinitions().map((b) => ({
        type: b.type,
        category: b.category,
        label: b.label,
        description: b.description,
      }))
    : [];

  const stamps = includeStamps
    ? listStampDefinitions().map((s) => ({
        id: s.id,
        label: s.label,
        category: s.category,
        partCount: s.parts.length,
        wireCount: s.wires?.length ?? 0,
      }))
    : [];

  return {
    conventions: {
      upAxis: "+Y",
      groundPlaneY: -0.5,
      floorBlockY: 0,
      gridRule:
        "1x1x1 blocks sit on INTEGER centers (e.g. [0, 0, 0] rests on groundPlaneY=-0.5). ALWAYS use inclusive integer `from` and `to` corners on fill_box / erase_box / paint_box so they align with add_parts on the exact same integer grid.",
      forwardAxis: "-Z (for vehicles, ships, and directional contraptions)",
      rotation:
        "[rx, ry, rz] in 90-degree quarter turns (integers 0..3 around X, Y, Z)",
      proportionQuantum: PROPORTION_QUANTUM,
      proportions:
        "Quantum Q = 0.25. Presets: brick (cube, unit), plate (plate, [1, 0.25, 1]), slab (plate, [1, 0.5, 1]), panel (cube, [0.25, 1, 1]), post (cylinder, [0.25, 1, 0.25]), beam (cube, [1, 0.25, 0.25]), arch (arch, shell doorway), slope (wedge). Example: ground plate at [0, -0.375, 0] scale [1, 0.25, 1]; panel beside a corner post at [-0.375, 0, 0] scale [0.25, 1, 1]. Same-layer parts may not share a quantum cell.",
      proportionPresets: PROPORTION_PRESETS.map((preset) => ({
        id: preset.id,
        label: preset.label,
        kind: preset.kind,
        occupancy: preset.occupancy,
        ...(preset.scale ? { scale: [...preset.scale] as [number, number, number] } : {}),
      })),
      scale:
        "[sx, sy, sz] on the Q = 0.25 lattice. Omit for a unit brick. Use the proportion presets (brick, plate [1, 0.25, 1], slab [1, 0.5, 1], panel [0.25, 1, 1], post [0.25, 1, 0.25], beam [1, 0.25, 0.25], arch, slope) so faces land flush.",
      defaultLayerId: DEFAULT_LAYER_ID,
      defaultMaterial: "matte",
      colorPalette:
        "Prefer swatches from the curated palettes (hex, finish, and material) instead of inventing arbitrary hex colors. The default family is toy; use plaster, harbor, or night when the scene calls for them.",
      shapeOrientations: {
        wedge:
          "Default [0,0,0]: flat bottom (-Y), tall back on -X, slope faces +X/+Y. Rotate Y ([0,ry,0]): ry=0 slopes toward +X, ry=1 toward -Z, ry=2 toward -X, ry=3 toward +Z.",
        corner_wedge:
          "Default [0,0,0]: flat bottom (-Y), vertical faces on -X and -Z, peak at (-X,+Y,-Z), slope faces +X/+Y/+Z.",
        stairs:
          "Default [0,0,0]: flat bottom (-Y), steps climb from +X (low) up to -X (high); same ry rotation rule as wedge.",
        arch: "Default [0,0,0]: opening passes along ±Z, pillars on ±X, flat top at +Y. Use [0,1,0] for an opening along ±X.",
        plate:
          "Proportion plate is scale [1, 0.25, 1] centered on its position (four stack inside one brick; ground contact at y = -0.375). A plate with no scale is the legacy half-height slab shifted down by 0.25.",
        dome: "Hemisphere resting flush on -Y, rising to +Y.",
      },
    },
    partKindsByCategory,
    materials,
    palettes: CURATED_PALETTES.map((family) => ({
      id: family.id,
      swatches: family.swatches.map((swatch) => ({
        hex: swatch.hex,
        name: swatch.name,
        finish: swatch.finish,
        material: swatch.material,
      })),
    })),
    ...(includeDecals ? { decals } : {}),
    ...(includeBehaviors ? { behaviors } : {}),
    environments: ["studio", "toybox", "night"] as const,
    ...(includeStamps ? { stamps } : {}),
    commandExamples: {
      fill_box: {
        type: "fill_box",
        from: [-3, 0, -3],
        to: [3, 0, 3],
        color: EXAMPLE_TOY_GROUND.hex,
        material: EXAMPLE_TOY_GROUND.material,
        layer: DEFAULT_LAYER_ID,
      },
      erase_box: {
        type: "erase_box",
        from: [0, 1, 3],
        to: [0, 2, 3],
      },
      paint_box: {
        type: "paint_box",
        from: [-3, 1, 3],
        to: [3, 1, 3],
        color: EXAMPLE_PLASTER_ROOF.hex,
        material: EXAMPLE_PLASTER_ROOF.material,
      },
      add_parts: {
        type: "add_parts",
        positions: [
          [-1, 2, 3],
          [1, 2, 3],
        ],
        kind: "cube",
        color: EXAMPLE_TOY_CORAL.hex,
        material: EXAMPLE_TOY_CORAL.material,
        rotation: [0, 0, 0],
        layer: DEFAULT_LAYER_ID,
      },
      add_plate: {
        type: "add_parts",
        positions: [[0, -0.375, 0]],
        kind: "plate",
        scale: [1, 0.25, 1],
        color: EXAMPLE_TOY_CORAL.hex,
        material: EXAMPLE_TOY_CORAL.material,
        layer: DEFAULT_LAYER_ID,
      },
      add_panel: {
        type: "add_parts",
        positions: [[-0.375, 0, 0]],
        kind: "cube",
        scale: [0.25, 1, 1],
        color: EXAMPLE_TOY_CORAL.hex,
        material: EXAMPLE_TOY_CORAL.material,
        layer: DEFAULT_LAYER_ID,
      },
      set_environment: {
        type: "set_environment",
        environmentId: "night",
      },
      set_hero_camera: {
        type: "set_hero_camera",
        camera: { position: [10, 8, 12], target: [0, 2, 0] },
      },
      reset_scene: {
        type: "reset_scene",
      },
    },
    commandTypes: [
      {
        type: "add_parts",
        summary: "Place one or more parts at explicit [x, y, z] centers",
        fields:
          "positions, color, layer, material?, kind?, rotation?, scale?, label?, decal?, behaviors?, props?",
      },
      {
        type: "remove_parts",
        summary: "Delete parts by ID (also removes attached wires)",
        fields: "ids",
      },
      {
        type: "update_parts",
        summary:
          "Patch color, material, kind, position, rotation, scale, behaviors, etc. on existing parts",
        fields: "ids, patch",
      },
      {
        type: "fill_box",
        summary:
          "Fill an inclusive integer 3D box with identical parts (prefer from/to over bounds)",
        fields:
          "from: [x,y,z], to: [x,y,z] (or bounds: {min,max}), color, layer, material?, kind?, rotation?, scale?, props?",
      },
      {
        type: "fill_sphere",
        summary: "Fill a solid or hollow sphere of parts around center",
        fields:
          "center, radius (0..64), hollow?, color, layer, material?, kind?, rotation?, scale?, props?",
      },
      {
        type: "erase_box",
        summary:
          "Delete all visible parts in an inclusive integer box (prefer from/to)",
        fields: "from: [x,y,z], to: [x,y,z] (or bounds: {min,max})",
      },
      {
        type: "paint_box",
        summary:
          "Repaint (and optionally change material of) visible parts in an inclusive integer box",
        fields:
          "from: [x,y,z], to: [x,y,z] (or bounds: {min,max}), color, material?",
      },
      {
        type: "flood_fill",
        summary: "Flood-fill connected same-color/material parts from start",
        fields: "start, color, material?, layer?, maxCount?",
      },
      {
        type: "extrude_face",
        summary:
          "Extrude a coplanar connected face one cell along cardinal unit direction",
        fields: "start, direction, maxCount?",
      },
      {
        type: "stamp_parts",
        summary:
          "Place a multi-part template with optional internal wires at origin",
        fields: "origin, parts, wires?, color, layer, material?, rotationY?",
      },
      {
        type: "add_wire",
        summary:
          "Connect two existing part IDs with a signal, power, or mechanical wire",
        fields:
          "fromPartId, toPartId, fromPort?, toPort?, kind?, condition?, label?, color?",
      },
      {
        type: "update_wire",
        summary: "Patch an existing wire by ID",
        fields: "id, patch",
      },
      {
        type: "remove_wire",
        summary: "Delete a wire by ID",
        fields: "id",
      },
      {
        type: "add_assembly",
        summary: "Create a compound Assembly rigid body/group",
        fields:
          "assembly: { id?, name, parts, transform, physicsMode, ownerId?, tags?, behaviors? }",
      },
      {
        type: "update_assembly",
        summary: "Update an existing assembly by ID",
        fields: "id, patch",
      },
      {
        type: "remove_assembly",
        summary: "Remove an assembly by ID",
        fields: "id",
      },
      {
        type: "add_layer",
        summary: "Add a new layer",
        fields: "id?, name?",
      },
      {
        type: "update_layer",
        summary: "Rename or toggle visibility on a layer",
        fields: "id, patch: { name?, visible? }",
      },
      {
        type: "remove_layer",
        summary:
          "Delete a layer and its parts (cannot delete the last remaining layer)",
        fields: "id",
      },
      {
        type: "reorder_layers",
        summary: "Set layerOrder array containing all existing layer IDs",
        fields: "layerOrder",
      },
      {
        type: "set_world_bounds",
        summary: "Set finite world bounds or null for infinite canvas",
        fields: "bounds: { min, max } | null",
      },
      {
        type: "set_workspace_mode",
        summary: 'Set workspace mode ("sculpt" | "lab")',
        fields: "mode",
      },
      {
        type: "set_environment",
        summary:
          'Set lighting/sky environment preset ("studio" | "toybox" | "night")',
        fields: "environmentId",
      },
      {
        type: "set_environment_field",
        summary: "Configure physics gravity, wind, water plane, or zones",
        fields: "field",
      },
      {
        type: "set_hero_camera",
        summary: "Set or clear the saved hero camera bookmark",
        fields: "camera: { position: [x,y,z], target: [x,y,z] } | null",
      },
      {
        type: "reset_scene",
        summary:
          "Clear all parts, assemblies, wires, and layers back to defaults",
        fields: "(none)",
      },
    ],
  };
};

const MAX_FLOATING_SAMPLE = 20;
const MAX_DETACHED_IDS_SAMPLE = 25;
const GROUND_PLANE_Y = -0.5;
const TOUCH_EPS = 0.05;

interface GroundedBody {
  id: string;
  part: Part;
  solid: ReturnType<typeof resolveSolid>;
}

export const analyzeStructuralGrounding = (
  state: SceneState
): StructuralDiagnostics => {
  const bodies: GroundedBody[] = [];
  let hiddenPartCount = 0;

  for (const [id, part] of Object.entries(state.parts)) {
    if (!part) continue;
    const layer = state.layers[part.layer];
    if (layer && !layer.visible) {
      hiddenPartCount += 1;
      continue;
    }
    bodies.push({ id, part, solid: resolveSolid(part) });
  }

  const n = bodies.length;
  if (n === 0) {
    return {
      visiblePartCount: 0,
      hiddenPartCount,
      groundedPartCount: 0,
      floatingPartCount: 0,
      componentCount: 0,
      floatingComponentCount: 0,
      floatingSample: [],
      floatingSampleTruncated: false,
    };
  }

  // Bucket each part into integer 1x1x1 spatial cells covered by its expanded AABB
  const cellMap = new Map<string, number[]>();
  const addToCell = (key: string, idx: number) => {
    const arr = cellMap.get(key);
    if (arr) arr.push(idx);
    else cellMap.set(key, [idx]);
  };

  for (let i = 0; i < n; i += 1) {
    const solid = bodies[i]!.solid;
    const minX = Math.floor(solid.center[0] - solid.halfExtents[0] - TOUCH_EPS);
    const maxX = Math.floor(solid.center[0] + solid.halfExtents[0] + TOUCH_EPS);
    const minY = Math.floor(solid.center[1] - solid.halfExtents[1] - TOUCH_EPS);
    const maxY = Math.floor(solid.center[1] + solid.halfExtents[1] + TOUCH_EPS);
    const minZ = Math.floor(solid.center[2] - solid.halfExtents[2] - TOUCH_EPS);
    const maxZ = Math.floor(solid.center[2] + solid.halfExtents[2] + TOUCH_EPS);
    for (let x = minX; x <= maxX; x += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        for (let z = minZ; z <= maxZ; z += 1) {
          addToCell(`${x},${y},${z}`, i);
        }
      }
    }
  }

  const neighbors: number[][] = Array.from({ length: n }, () => []);
  const seenPairs = new Set<string>();
  for (const bucket of cellMap.values()) {
    if (bucket.length < 2) continue;
    for (let a = 0; a < bucket.length; a += 1) {
      for (let b = a + 1; b < bucket.length; b += 1) {
        const i = bucket[a]!;
        const j = bucket[b]!;
        const pairKey = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        if (areSolidsFaceAdjacent(bodies[i]!.solid, bodies[j]!.solid)) {
          neighbors[i]!.push(j);
          neighbors[j]!.push(i);
        }
      }
    }
  }

  const visited = new Uint8Array(n);
  const grounded = new Uint8Array(n);
  let componentCount = 0;
  let floatingComponentCount = 0;

  for (let i = 0; i < n; i += 1) {
    if (visited[i]) continue;
    componentCount += 1;
    const queue = [i];
    visited[i] = 1;
    let componentTouchesGround = false;

    for (let head = 0; head < queue.length; head += 1) {
      const curr = queue[head]!;
      const solid = bodies[curr]!.solid;
      if (solid.center[1] - solid.halfExtents[1] <= GROUND_PLANE_Y + TOUCH_EPS) {
        componentTouchesGround = true;
      }
      for (const nxt of neighbors[curr]!) {
        if (!visited[nxt]) {
          visited[nxt] = 1;
          queue.push(nxt);
        }
      }
    }

    if (componentTouchesGround) {
      for (const idx of queue) grounded[idx] = 1;
    } else {
      floatingComponentCount += 1;
    }
  }

  let groundedPartCount = 0;
  const floatingSample: FloatingPartSample[] = [];
  let floatingPartCount = 0;

  for (let i = 0; i < n; i += 1) {
    if (grounded[i]) {
      groundedPartCount += 1;
    } else {
      floatingPartCount += 1;
      if (floatingSample.length < MAX_FLOATING_SAMPLE) {
        const body = bodies[i]!;
        floatingSample.push({
          id: body.id,
          pos: [
            body.part.position[0],
            body.part.position[1],
            body.part.position[2],
          ],
          kind: body.part.kind,
        });
      }
    }
  }

  return {
    visiblePartCount: n,
    hiddenPartCount,
    groundedPartCount,
    floatingPartCount,
    componentCount,
    floatingComponentCount,
    floatingSample,
    floatingSampleTruncated: floatingPartCount > MAX_FLOATING_SAMPLE,
  };
};

export const inspectSceneDiagnostics = (
  state: SceneState
): SceneDiagnosticsReport => {
  const structural = analyzeStructuralGrounding(state);
  const hasFunctionalParts = Object.values(state.parts).some(
    (part) => part && getPartDefinition(part.kind).category === "functional"
  );

  const report: SceneDiagnosticsReport = {
    totalParts: Object.keys(state.parts).length,
    totalWires: Object.keys(state.wires ?? {}).length,
    totalLayers: Object.keys(state.layers).length,
    occupiedBounds: computeOccupiedBounds(state.parts),
    structural,
    vehicleDiagnosticsApplicable: hasFunctionalParts,
  };

  if (hasFunctionalParts) {
    const rawShip = analyzeShipDiagnostics(state.parts, "faces");
    report.ship = {
      ...rawShip,
      detachedCount: rawShip.detachedIds.length,
      detachedIds: rawShip.detachedIds.slice(0, MAX_DETACHED_IDS_SAMPLE),
      detachedIdsTruncated:
        rawShip.detachedIds.length > MAX_DETACHED_IDS_SAMPLE,
    };
    report.contraption = analyzeContraption(state.parts);
    report.coach = analyzePhysicsCoach(state.parts);
  }

  return report;
};
