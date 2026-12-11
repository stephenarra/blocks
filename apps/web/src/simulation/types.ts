import type {
  Part,
  PartDetachedEvent,
  PhysicsMode,
  Position,
  QuarterTurn,
  Quaternion,
  SalvagePickup,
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

export interface LiveSalvageBody {
  pickup: SalvagePickup;
  bodyId: string;
  position: Position;
  quaternion: Quaternion;
}

export interface AttachPartResult {
  bodyId: string;
  partId: string;
  mass: number;
  localCom: Position;
  attachedBehaviors: string[];
}

export interface SpawnSalvageOptions {
  salvageId?: string;
  sourceAssemblyId?: string | null;
  ownerId?: string | null;
  ownerCooldownMs?: number;
  initialVelocity?: Position;
  now?: number;
}

export interface SimulationRuntime {
  readonly bodies: readonly SimulatedBody[];
  readonly activeSignals: ReadonlySet<string>;
  readonly activeWires: ReadonlySet<string>;
  readonly bodiesVersion: number;
  step: (dt: number, input?: PlayerInputState) => void;
  pokeBody: (bodyId: string, impulse?: Position) => void;
  applyBodyImpulse: (
    bodyId: string,
    impulse: Position,
    localOffset?: Position
  ) => void;
  applyBodyTorque: (bodyId: string, torque: Position) => void;
  getBodyMassProperties: (
    bodyId: string
  ) => { mass: number; localCom: Position; linvel: Position } | null;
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
  /** Spawns a collectable Rapier rigid-body salvage item from a PartDetachedEvent */
  spawnSalvageFromDetachment: (
    event: PartDetachedEvent,
    part: Part,
    options?: SpawnSalvageOptions
  ) => SalvagePickup;
  /** Spawns a collectable Rapier rigid-body salvage item from a SalvagePickup payload */
  spawnSalvagePickup: (pickup: SalvagePickup) => void;
  /** Removes a live salvage rigid body once claimed or expired */
  removeSalvagePickup: (salvageId: string) => boolean;
  /** Lists all active live salvage rigid bodies and their current world poses */
  getSalvagePickups: () => LiveSalvageBody[];
  /** Applies continuous magnet attraction impulse to eligible salvage near `targetBodyId` */
  applyMagnetAttraction: (
    targetBodyId: string,
    radius: number,
    strength: number,
    dt: number,
    now?: number,
    claimerId?: string | null
  ) => LiveSalvageBody[];
  /** Applies an instant radial Magnet Pulse impulse toward `origin` */
  applyMagnetPulse: (
    origin: Position,
    radius: number,
    strength: number,
    now?: number,
    claimerId?: string | null
  ) => LiveSalvageBody[];
  /**
   * Dynamically attaches a part (collider + recomputed mass/CoM + PartBehaviors)
   * onto a running Rapier rigid body without resetting the simulation.
   */
  attachPartToLiveAssembly: (
    bodyId: string,
    partId: string,
    part: Part,
    localPosition: Position,
    rotation?: QuarterTurn
  ) => AttachPartResult | null;
  /**
   * Detaches a part from a live Rapier rigid body (removing its collider(s) and behaviors
   * while preserving the body's pose/velocity) and returns a `PartDetachedEvent`.
   */
  detachPartFromLiveAssembly: (
    bodyId: string,
    partId: string,
    cause?: PartDetachedEvent["cause"]
  ) => { event: PartDetachedEvent; part: Part } | null;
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
