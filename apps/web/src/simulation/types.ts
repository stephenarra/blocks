import type {
  Part,
  PhysicsMode,
  Position,
  Quaternion,
  SceneState,
} from "@blocks/core";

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

export interface NearbyBodyHandle {
  id: string;
  position: Position;
  physicsMode: PhysicsMode;
  applyImpulse: (impulse: Position) => void;
}

export interface InputSignalSummary {
  /** Total number of incoming wires connected to this part */
  total: number;
  /** Number of currently active (HIGH) incoming wires */
  active: number;
  /** Per-port HIGH state keyed by wire.toPort (or "default" if unspecified) */
  byPort: Record<string, boolean>;
}

export interface SimulationPartContext {
  bodyId: string;
  part: SimulatedPart;
  /** Merged per-instance behavior config (from BehaviorInstance.config) */
  config?: Record<string, unknown>;
  applyImpulse: (impulse: Position, localOffset?: Position) => void;
  applyTorqueImpulse: (torque: Position) => void;
  getTranslation: () => Position;
  getRotation: () => Quaternion;
  getLinvel: () => Position;
  setLinvel: (vel: Position) => void;
  queryNearbyBodies: (radius: number) => NearbyBodyHandle[];
  emitSignal: (active: boolean) => void;
  isSignaled: () => boolean;
  getInputSignals: () => InputSignalSummary;
  isToggled: () => boolean;
  spawnLiveBody: (
    kind: "sphere" | "patrol_bot",
    position: Position,
    color?: string
  ) => void;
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

export interface SimBodyPose {
  p: Position;
  q: Quaternion;
  loosePart?: Part;
  velocity?: Position;
  angularVelocity?: Position;
}

export interface SimRuntimeSnapshot {
  bodies: Record<string, SimBodyPose>;
  signals: string[];
}

export interface SimulationRuntime {
  readonly bodies: readonly SimulatedBody[];
  readonly activeSignals: ReadonlySet<string>;
  readonly activeWires: ReadonlySet<string>;
  readonly bodiesVersion: number;
  step: (dt: number, input?: PlayerInputState) => void;
  pokeBody: (bodyId: string, impulse?: Position) => void;
  toggleBodySwitches: (bodyId: string) => boolean;
  /** Activates real interactive mechanisms on a body (toggles clicked switch, triggers spawners/launchers) */
  activateBodyControl: (bodyId: string, worldPoint?: Position) => boolean;
  spawnLiveBody: (
    kind: "sphere" | "patrol_bot",
    position: Position,
    color?: string
  ) => void;
  spawnLoosePart: (id: string, part: Part) => void;
  removeLoosePart: (id: string) => boolean;
  /** Hot-syncs blueprint edits (new/deleted/updated parts & wires) into the live physics world without resetting moving bodies */
  syncBlueprint: (nextState: SceneState) => void;
  /** Exports compact body poses & active signals for multiplayer host broadcast */
  exportSnapshot: () => SimRuntimeSnapshot;
  /** Applies a remote host's snapshot into local bodies & Rapier state (for seamless peer sync & failover) */
  applyRemoteSnapshot: (snapshot: SimRuntimeSnapshot) => void;
  /** Captures the live world poses back into a SceneState checkpoint */
  captureLiveSceneState: (baseState: SceneState) => SceneState;
  dispose: () => void;
}
