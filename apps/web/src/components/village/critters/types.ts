import type {
  CritterPersonality,
  CritterSpecies,
  GardenState,
  VillagerActivity,
} from "@blocks/core";
import type * as T from "three";

export type CritterRole =
  | "courier"
  | "carter"
  | "miller"
  | "warden"
  | "vendor"
  | "gardener"
  | "fisher"
  | "watchtower";

export interface CritterTraits {
  species: CritterSpecies;
  personality: CritterPersonality;
  /** Which curated Beatrix Potter / Redwall watercolor outfit swatch (0..2). */
  variantIndex: number;
  /** Subtle per-individual height multiplier (0.94..1.07). */
  heightScale: number;
  /** Subtle per-individual stoutness multiplier (0.94..1.08). */
  widthScale: number;
  /** Resting ear asymmetry: [leftZ, rightZ, leftX, rightX] in radians. */
  earRest: readonly [number, number, number, number];
  /** Procedural accessory toggles for visual variety. */
  wearsHat: boolean;
  carriesSatchel: boolean;
  wearsNeckerchief: boolean;
  /** Stride/hop cadence multiplier from personality + seed. */
  cadenceScale: number;
  /** Bounce/waddle expressiveness multiplier. */
  bounceScale: number;
  /** Phase offset (0..2π) so neighbors never breathe or twitch in lockstep. */
  phaseOffset: number;
  /** Interval (seconds) between spontaneous ear twitches or curious glances. */
  quirkPeriod: number;
}

export interface CritterPoseInput {
  time: number;
  distance: number;
  moving: boolean;
  slope: number;
  dusk: boolean;
  activity: VillagerActivity | "garden" | "fish";
  /** 0..1 progress during a market handoff. */
  exchange?: number;
  /** Whether the villager is carrying goods/loaves. */
  loaded?: boolean;
  /** Optional kitchen garden state for gardening hedgehogs/rabbits. */
  garden?: GardenState;
}

export interface SpeciesPartGeometries {
  head: T.BufferGeometry;
  leftEar: T.BufferGeometry;
  rightEar: T.BufferGeometry;
  torso: T.BufferGeometry;
  leftArm: T.BufferGeometry;
  rightArm: T.BufferGeometry;
  leftLeg: T.BufferGeometry;
  rightLeg: T.BufferGeometry;
  tail: T.BufferGeometry;
  hat: T.BufferGeometry | null;
  neckerchief: T.BufferGeometry;
}

export interface CritterPropGeometries {
  basket: T.BufferGeometry;
  crate: T.BufferGeometry;
  wheelbarrowBed: T.BufferGeometry;
  wheelbarrowWheel: T.BufferGeometry;
  mallet: T.BufferGeometry;
  lanternStaff: T.BufferGeometry;
  wateringCan: T.BufferGeometry;
  waterStream: T.BufferGeometry;
  satchel: T.BufferGeometry;
  creel: T.BufferGeometry;
}

export interface CritterGeometryKit {
  /** Cached 3 curated watercolor outfit variants per species. */
  species: Record<CritterSpecies, readonly SpeciesPartGeometries[]>;
  props: CritterPropGeometries;
  shadowGeo: T.BufferGeometry;
  shadowMat: T.MeshBasicMaterial;
  dispose: () => void;
}

export interface ArticulatedCritter3D {
  root: T.Group;
  species: CritterSpecies;
  traits: CritterTraits;
  pose: (input: CritterPoseInput) => void;
  /** Flush root visibility/transforms into a shared batched renderer. */
  sync: () => void;
  dispose: () => void;
}
