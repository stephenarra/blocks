/**
 * Pure TypeScript core for the clean village engine.
 *
 * The world is a deterministic 24x24 island with a winding brook, sandy banks,
 * a lush meadow center, and gentle hills near the back edges. Players stack
 * blocks on cells; `resolve.ts` turns those stacks into a village plan.
 */

export const GRID_SIZE = 24;
export const MAX_HEIGHT = 4;
export const MAX_WATER_HEIGHT = 1;
export const DEFAULT_SEED = 1337;

export type TerrainKind = "water" | "bank" | "meadow" | "hill";

export interface TerrainCell {
  kind: TerrainKind;
  /** Terrain elevation: 0 for water/bank/meadow, 1 for hills. */
  elevation: number;
}

export interface VillageWorldState {
  seed: number;
  size: number;
  /** Terrain grid indexed as terrain[z][x]. */
  terrain: TerrainCell[][];
  /** Block stack heights keyed by "x,z". Missing entries are height 0. */
  heights: Map<string, number>;
  /** Tree markers keyed by "x,z". */
  trees: Set<string>;
  version: number;
}

export interface VillageWorld {
  getTerrain(x: number, z: number): TerrainCell | undefined;
  getHeight(x: number, z: number): number;
  inBounds(x: number, z: number): boolean;
  place(x: number, z: number): boolean;
  erase(x: number, z: number): boolean;
  paintTerrain(
    x: number,
    z: number,
    kind: "meadow" | "water" | "hill"
  ): boolean;
  toggleTree(x: number, z: number): boolean;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  reset(seed?: number): void;
  getState(): VillageWorldState;
}

export function coordKey(x: number, z: number): string {
  return `${x},${z}`;
}

/** Small deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTerrain(seed: number): TerrainCell[][] {
  const size = GRID_SIZE;
  const center = (size - 1) / 2;
  const rand = mulberry32(seed);
  const phase = rand() * Math.PI * 2;
  const brookPhase = rand() * Math.PI * 2;
  const edgePhase = rand() * Math.PI * 2;

  const brookX = new Array<number>(size);
  for (let z = 0; z < size; z += 1) {
    const angle = z * 0.42 + brookPhase;
    brookX[z] =
      center +
      Math.sin(angle) * (size * 0.17) +
      Math.sin(angle * 2.3 + phase) * (size * 0.05);
  }

  // First classify water, banks, and open meadow interior.
  const baseKind: TerrainKind[][] = [];
  for (let z = 0; z < size; z += 1) {
    const row: TerrainKind[] = [];
    for (let x = 0; x < size; x += 1) {
      const dx = (x - center) / (size * 0.5);
      const dz = (z - center) / (size * 0.5);
      const angle = Math.atan2(dz, dx);
      const edgeNoise =
        Math.sin(angle * 3 + edgePhase) * 0.055 +
        Math.sin(angle * 5 - edgePhase * 1.7) * 0.03;
      const dist = Math.hypot(dx, dz * 1.04);
      const isLand = dist + edgeNoise < 0.8;
      const distToBrook = Math.abs(x - brookX[z]!);

      if (!isLand) {
        row.push("water");
        continue;
      }

      // Winding brook, 2-3 cells wide, with a sandy bank on either side.
      if (distToBrook <= 1.05) {
        row.push("water");
        continue;
      }

      const nearCoast = dist + edgeNoise > 0.69;
      if (distToBrook <= 2.15 || nearCoast) {
        row.push("bank");
        continue;
      }

      row.push("meadow");
    }
    baseKind.push(row);
  }

  // Carve clear, scenic hill knolls framing the central glade: a northwest
  // shoulder, an east-southeast rise beside the brook, and a smaller
  // southwest rise. Each knoll slides to the best interior meadow patch near
  // its target so it never spills onto the brook, shore, or central glade.
  const knollSpecs = [
    { offsetX: -5.4, offsetZ: -4.6, radius: 2.7 },
    { offsetX: 5.2, offsetZ: 5.0, radius: 2.8 },
    { offsetX: -5.2, offsetZ: 4.8, radius: 2.2 },
  ];
  const gladeRadius = 4.5;
  const hillCells = new Set<string>();

  for (let knollIndex = 0; knollIndex < knollSpecs.length; knollIndex += 1) {
    const spec = knollSpecs[knollIndex]!;
    let best: {
      x: number;
      z: number;
      count: number;
      score: number;
      offsetX: number;
      offsetZ: number;
    } | null = null;

    for (let dz = -3; dz <= 3; dz += 0.5) {
      for (let dx = -3; dx <= 3; dx += 0.5) {
        const anchorX = center + spec.offsetX + dx;
        const anchorZ = center + spec.offsetZ + dz;
        if (Math.hypot(anchorX - center, anchorZ - center) < 6.0) continue;
        let count = 0;
        for (
          let z = Math.floor(anchorZ - spec.radius);
          z <= Math.ceil(anchorZ + spec.radius);
          z += 1
        ) {
          for (
            let x = Math.floor(anchorX - spec.radius);
            x <= Math.ceil(anchorX + spec.radius);
            x += 1
          ) {
            if (x < 0 || z < 0 || x >= size || z >= size) continue;
            if (Math.hypot(x - anchorX, z - anchorZ) > spec.radius) continue;
            if (Math.hypot(x - center, z - center) <= gladeRadius) continue;
            if (baseKind[z]?.[x] !== "meadow") continue;
            count += 1;
          }
        }
        const score = count - Math.hypot(dx, dz) * 1.15;
        if (
          !best ||
          score > best.score + 1e-9 ||
          (Math.abs(score - best.score) <= 1e-9 &&
            (dz < best.offsetZ ||
              (dz === best.offsetZ && dx < best.offsetX)))
        ) {
          best = {
            x: anchorX,
            z: anchorZ,
            count,
            score,
            offsetX: dx,
            offsetZ: dz,
          };
        }
      }
    }

    if (!best || best.count < 5) continue;
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (baseKind[z]?.[x] !== "meadow") continue;
        if (Math.hypot(x - center, z - center) <= gladeRadius) continue;
        const wobble =
          Math.sin(x * 0.62 + z * 0.48 + phase + knollIndex * 2.1) * 0.42 +
          Math.sin(x * 0.27 - z * 0.55 + phase * 1.4 + knollIndex * 0.9) *
            0.28;
        if (Math.hypot(x - best.x, z - best.z) + wobble < spec.radius) {
          hillCells.add(coordKey(x, z));
        }
      }
    }
  }

  // Trim isolated single-cell hill specks so each knoll reads as a clean rise.
  const cleanedHillCells = new Set<string>();
  for (const key of hillCells) {
    const [hxPart, hzPart] = key.split(",");
    const hx = Number(hxPart);
    const hz = Number(hzPart);
    let neighbors = 0;
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dz === 0) continue;
        if (hillCells.has(coordKey(hx + dx, hz + dz))) neighbors += 1;
      }
    }
    if (neighbors >= 2) cleanedHillCells.add(key);
  }
  hillCells.clear();
  for (const key of cleanedHillCells) hillCells.add(key);

  const terrain: TerrainCell[][] = [];
  for (let z = 0; z < size; z += 1) {
    const row: TerrainCell[] = [];
    for (let x = 0; x < size; x += 1) {
      if (hillCells.has(coordKey(x, z))) {
        row.push({ kind: "hill", elevation: 1 });
      } else {
        row.push({ kind: baseKind[z]?.[x] ?? "meadow", elevation: 0 });
      }
    }
    terrain.push(row);
  }

  return terrain;
}

function maxHeightFor(cell: TerrainCell | undefined): number {
  if (!cell) return 0;
  return cell.kind === "water" ? MAX_WATER_HEIGHT : MAX_HEIGHT;
}

interface WorldSnapshot {
  terrain: TerrainCell[][];
  heights: Map<string, number>;
  trees: Set<string>;
}

function cloneTerrain(terrain: TerrainCell[][]): TerrainCell[][] {
  return terrain.map((row) => row.map((cell) => ({ ...cell })));
}

class VillageWorldController implements VillageWorld {
  private seed: number;
  private terrain: TerrainCell[][];
  private heights = new Map<string, number>();
  private trees = new Set<string>();
  private undoStack: WorldSnapshot[] = [];
  private redoStack: WorldSnapshot[] = [];
  private version = 0;

  constructor(seed: number) {
    this.seed = seed;
    this.terrain = createTerrain(seed);
    this.reset(seed);
  }

  getTerrain(x: number, z: number): TerrainCell | undefined {
    if (!this.inBounds(x, z)) return undefined;
    return this.terrain[z]?.[x];
  }

  getHeight(x: number, z: number): number {
    return this.heights.get(coordKey(x, z)) ?? 0;
  }

  inBounds(x: number, z: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(z) &&
      x >= 0 &&
      z >= 0 &&
      x < GRID_SIZE &&
      z < GRID_SIZE
    );
  }

  place(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    const current = this.heights.get(key) ?? 0;
    const max = maxHeightFor(this.getTerrain(x, z));
    if (current >= max) return false;

    this.pushUndo();
    this.heights.set(key, current + 1);
    this.version += 1;
    return true;
  }

  erase(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    const current = this.heights.get(key) ?? 0;
    if (current <= 0) return false;

    this.pushUndo();
    if (current === 1) {
      this.heights.delete(key);
    } else {
      this.heights.set(key, current - 1);
    }
    this.version += 1;
    return true;
  }

  paintTerrain(
    x: number,
    z: number,
    kind: "meadow" | "water" | "hill"
  ): boolean {
    if (!this.inBounds(x, z)) return false;
    this.pushUndo();
    const elevation = kind === "hill" ? 1 : 0;
    this.terrain[z]![x] = { kind, elevation };
    if (kind === "water") {
      const key = coordKey(x, z);
      this.heights.delete(key);
      this.trees.delete(key);
    }
    this.version += 1;
    return true;
  }

  toggleTree(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const cell = this.getTerrain(x, z);
    if (!cell || cell.kind === "water") return false;
    if (this.getHeight(x, z) !== 0) return false;
    this.pushUndo();
    const key = coordKey(x, z);
    if (this.trees.has(key)) {
      this.trees.delete(key);
    } else {
      this.trees.add(key);
    }
    this.version += 1;
    return true;
  }

  undo(): boolean {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return false;
    this.redoStack.push(this.snapshot());
    this.terrain = cloneTerrain(snapshot.terrain);
    this.heights = new Map(snapshot.heights);
    this.trees = new Set(snapshot.trees);
    this.version += 1;
    return true;
  }

  redo(): boolean {
    const snapshot = this.redoStack.pop();
    if (!snapshot) return false;
    this.undoStack.push(this.snapshot());
    this.terrain = cloneTerrain(snapshot.terrain);
    this.heights = new Map(snapshot.heights);
    this.trees = new Set(snapshot.trees);
    this.version += 1;
    return true;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  reset(seed?: number): void {
    this.seed = seed ?? this.seed;
    this.terrain = createTerrain(this.seed);
    this.heights = new Map();
    this.trees = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.seedStarterHamlet();
    this.version += 1;
  }

  getState(): VillageWorldState {
    return {
      seed: this.seed,
      size: GRID_SIZE,
      terrain: cloneTerrain(this.terrain),
      heights: new Map(this.heights),
      trees: new Set(this.trees),
      version: this.version,
    };
  }

  loadState(state: VillageWorldState): void {
    this.seed = state.seed;
    this.terrain = cloneTerrain(state.terrain);
    this.heights = new Map(state.heights);
    this.trees = new Set(state.trees);
    this.undoStack = [];
    this.redoStack = [];
    this.version = state.version;
  }

  private snapshot(): WorldSnapshot {
    return {
      terrain: cloneTerrain(this.terrain),
      heights: new Map(this.heights),
      trees: new Set(this.trees),
    };
  }

  private pushUndo(): void {
    this.undoStack.push(this.snapshot());
    this.redoStack = [];
  }

  /** Populate 3 cottages + 1 bridge so the island is alive on load. */
  private seedStarterHamlet(): void {
    const size = GRID_SIZE;
    const center = (size - 1) / 2;

    // Bridge: the water cell closest to the island center.
    let bridge: { x: number; z: number } | null = null;
    let bestWaterDist = Number.POSITIVE_INFINITY;
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (this.terrain[z]?.[x]?.kind !== "water") continue;
        const dist = (x - center) ** 2 + (z - center) ** 2;
        if (dist < bestWaterDist) {
          bestWaterDist = dist;
          bridge = { x, z };
        }
      }
    }
    if (bridge) {
      this.heights.set(coordKey(bridge.x, bridge.z), 1);
    }

    // Cottages: well-spaced meadow cells near the center, isolated from each other.
    const candidates: { x: number; z: number; dist: number }[] = [];
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = this.terrain[z]?.[x];
        if (!cell || cell.kind !== "meadow" || cell.elevation !== 0) continue;
        if (bridge && x === bridge.x && z === bridge.z) continue;
        candidates.push({ x, z, dist: (x - center) ** 2 + (z - center) ** 2 });
      }
    }
    candidates.sort(
      (a, b) => a.dist - b.dist || a.z - b.z || a.x - b.x
    );

    const placed: { x: number; z: number }[] = [];
    for (const candidate of candidates) {
      if (placed.length >= 3) break;
      const tooClose = placed.some(
        (p) => Math.abs(p.x - candidate.x) + Math.abs(p.z - candidate.z) < 2
      );
      const nearBridge =
        bridge !== null &&
        Math.abs(bridge.x - candidate.x) + Math.abs(bridge.z - candidate.z) < 2;
      if (tooClose || nearBridge) continue;
      placed.push({ x: candidate.x, z: candidate.z });
    }

    for (const cottage of placed) {
      this.heights.set(coordKey(cottage.x, cottage.z), 1);
    }
  }
}

export function createVillageWorld(seed: number = DEFAULT_SEED): VillageWorld {
  return new VillageWorldController(seed);
}

export function createVillageWorldFromState(
  state: VillageWorldState
): VillageWorld {
  const world = new VillageWorldController(state.seed);
  world.loadState(state);
  return world;
}
