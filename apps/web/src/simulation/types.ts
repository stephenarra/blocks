import type { Part, PhysicsMode, Position, Quaternion } from "@blocks/core";

export interface PlayerInputState {
  moveX: number;
  moveY: number;
  actionPrimary: boolean;
  actionSecondary: boolean;
  jump: boolean;
}

export const EMPTY_PLAYER_INPUT: PlayerInputState = {
  moveX: 0,
  moveY: 0,
  actionPrimary: false,
  actionSecondary: false,
  jump: false,
};

export interface SimulatedPart extends Part {
  id: string;
  /** Position relative to the rigid body's center of mass / origin */
  localPosition: Position;
}

export interface SimulatedBody {
  id: string;
  name: string;
  physicsMode: PhysicsMode;
  parts: SimulatedPart[];
  position: Position;
  quaternion: Quaternion;
  scale: number;
}

export interface SimulationPartContext {
  bodyId: string;
  part: SimulatedPart;
  applyImpulse: (impulse: Position, localOffset?: Position) => void;
  applyTorqueImpulse: (torque: Position) => void;
  getTranslation: () => Position;
  getRotation: () => Quaternion;
}

export interface PartBehavior {
  kind: string;
  onAttach?: (ctx: SimulationPartContext) => void;
  onTick?: (
    dt: number,
    input: PlayerInputState,
    ctx: SimulationPartContext
  ) => void;
  onCollision?: (
    impulse: number,
    otherBodyId: string,
    ctx: SimulationPartContext
  ) => void;
}

export interface SimulationRuntime {
  readonly bodies: readonly SimulatedBody[];
  step: (dt: number, input?: PlayerInputState) => void;
  pokeBody: (bodyId: string, impulse?: Position) => void;
  dispose: () => void;
}
