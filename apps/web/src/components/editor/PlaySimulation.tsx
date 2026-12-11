import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { type ThreeEvent, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { SceneState } from "@blocks/core";
import {
  collectNewRemoteActions,
  createSimulationRuntime,
  isLocalPhysicsHost,
  readHostSimSnapshot,
  sendRemoteSimAction,
  SIM_STATE_FIELD,
  type SimAwarenessLike,
  type SimulatedBody,
  type SimulationRuntime,
} from "@/simulation";
import { playRotateSound } from "@/lib/sound";
import { StoreContext } from "@/stores/editor/useStore";
import { useSnapshot } from "valtio";
import { CubesRenderer, type CubeRenderItem } from "./Cubes";
import EnvironmentFieldVisuals from "./EnvironmentFieldVisuals";
import { type RigMotionState } from "./RiggedPart";
import SensorVolumes, { type SensorVisualEntry } from "./SensorVolumes";
import Wires from "./Wires";

interface PlaySimulationProps {
  sceneState: SceneState;
  /** When true (Live Build mode), blueprint edits hot-sync into the running physics world */
  liveSync?: boolean;
  /** Optional standalone reset trigger (used by Playable 3D Postcards outside StoreProvider) */
  resetSeq?: number;
  /** Optional standalone trigger to drop a physics sphere onto the creation */
  dropBallSeq?: number;
  /** When true, clicking any body applies a fun upward/radial physics impulse */
  blastOnClick?: boolean;
  onBlast?: () => void;
}

const BROADCAST_INTERVAL_MS = 50; // ~20 Hz host state broadcast
const INTERACTIVE_CONTROL_KINDS = new Set(["switch", "spawner", "launcher"]);
const tempTargetPos = new THREE.Vector3();
const tempTargetQuat = new THREE.Quaternion();

const SIGNAL_REACTIVE_KINDS = new Set([
  "lamp",
  "switch",
  "pressure_plate",
  "proximity_eye",
  "touch_bumper",
  "tilt_sensor",
  "timer_pulse",
  "altitude_sensor",
  "and_gate",
  "or_gate",
  "not_gate",
  "xor_gate",
  "clock",
  "delay",
]);

const SIGNAL_DRIVEN_RIG_KINDS = new Set(["motor", "piston"]);

const SimulatedBodyMesh = ({
  body,
  activeSignals,
  motionRef,
  registerRef,
  onInteract,
}: {
  body: SimulatedBody;
  activeSignals: ReadonlySet<string>;
  motionRef: React.MutableRefObject<RigMotionState>;
  registerRef: (id: string, group: THREE.Group | null) => void;
  onInteract: (body: SimulatedBody, e: ThreeEvent<MouseEvent>) => void;
}) => {
  const items = useMemo<CubeRenderItem[]>(
    () =>
      body.parts.map((part) => {
        const isReactive = SIGNAL_REACTIVE_KINDS.has(part.kind);
        const isOn = activeSignals.has(part.id);
        let color = part.color;
        let material = part.material;
        if (isReactive) {
          if (isOn) {
            material = "emissive";
          } else {
            material = part.kind === "lamp" ? "matte" : part.material;
            if (part.kind === "lamp") {
              color = "#334155";
            }
          }
        }
        return {
          id: part.id,
          position: part.localPosition,
          color,
          material,
          kind: part.kind,
          rotation: part.rotation,
          scale: part.scale,
          studs: part.studs,
        };
      }),
    [body.parts, activeSignals]
  );

  return (
    <group
      ref={(el) => registerRef(body.id, el)}
      name={`sim_body:${body.id}`}
      position={body.position}
      quaternion={body.quaternion}
      scale={body.scale}
      onClick={(e) => onInteract(body, e)}
    >
      <CubesRenderer data={items} rigMotionRef={motionRef} />
    </group>
  );
};

/**
 * Synced Co-op Lab Test 60fps Rapier Physics Renderer.
 * - Inside StoreProvider (Editor): lowest connected Yjs Awareness clientID acts as Physics Host,
 *   stepping Rapier and broadcasting compact dynamic body poses + active wire signals at ~20Hz.
 * - Outside StoreProvider (Playable 3D Postcard /m/[id]): runs standalone local Rapier physics
 *   with optional click-to-blast impulses and cannonball drops.
 */
export default function PlaySimulation({
  sceneState,
  liveSync = false,
  resetSeq = 0,
  dropBallSeq = 0,
  blastOnClick = false,
  onBlast,
}: PlaySimulationProps) {
  const store = useContext(StoreContext);
  const hasStore = Boolean(store && store.provider && store.localState);
  const awareness = (
    hasStore ? store.provider.awareness : null
  ) as unknown as SimAwarenessLike | null;
  const fallbackLocalState = useMemo(
    () => ({
      physicsResetSeq: 0,
    }),
    []
  );
  const localSnap = useSnapshot(hasStore ? store.localState : fallbackLocalState);
  const physicsResetSeq = (localSnap.physicsResetSeq ?? 0) + resetSeq;
  const setIsPhysicsHost = hasStore ? store.actions.setIsPhysicsHost : null;

  const runtimeRef = useRef<SimulationRuntime | null>(null);
  const sceneStateRef = useRef<SceneState>(sceneState);
  sceneStateRef.current = sceneState;

  const groupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const motionRefs = useRef<
    Map<string, React.MutableRefObject<RigMotionState>>
  >(new Map());
  const prevPositionsRef = useRef<Map<string, [number, number, number]>>(
    new Map()
  );

  const getMotionRef = (bodyId: string) => {
    let ref = motionRefs.current.get(bodyId);
    if (!ref) {
      ref = { current: { speed: 0 } };
      motionRefs.current.set(bodyId, ref);
    }
    return ref;
  };
  const lastBodiesVersionRef = useRef<number>(0);
  const lastSignalKeyRef = useRef<string>("");
  const lastWireKeyRef = useRef<string>("");

  const isHostRef = useRef<boolean>(true);
  const lastBroadcastAtRef = useRef<number>(0);
  const broadcastSeqRef = useRef<number>(0);
  const lastRemoteSnapshotRef = useRef<{ hostId: number; seq: number } | null>(null);
  const lastPeerActionByClientRef = useRef<Map<number, number>>(new Map());

  const [bodies, setBodies] = useState<readonly SimulatedBody[]>([]);
  const [activeSignals, setActiveSignals] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [activeWires, setActiveWires] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  // Drop a physics cannonball when requested by standalone Postcard controls
  useEffect(() => {
    if (dropBallSeq <= 0) return;
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const jitterX = (Math.random() - 0.5) * 2.5;
    const jitterZ = (Math.random() - 0.5) * 2.5;
    runtime.spawnLiveBody("sphere", [jitterX, 9.5, jitterZ], "#F97316");
    playRotateSound();
  }, [dropBallSeq]);

  // Track Physics Host election & incoming peer control activations via Yjs Awareness
  useEffect(() => {
    if (!awareness) {
      isHostRef.current = true;
      return;
    }
    const syncHostAndActions = () => {
      if (typeof awareness.getStates !== "function") return;
      const hostNow = isLocalPhysicsHost(awareness);
      isHostRef.current = hostNow;
      setIsPhysicsHost?.(hostNow);

      const runtime = runtimeRef.current;
      if (!runtime) return;

      if (hostNow) {
        const peerActions = collectNewRemoteActions(
          awareness,
          lastPeerActionByClientRef.current
        );
        for (const action of peerActions) {
          if (action.type === "activate_control") {
            runtime.activateBodyControl(action.bodyId);
          }
        }
      } else {
        const remote = readHostSimSnapshot(awareness);
        const last = lastRemoteSnapshotRef.current;
        if (remote && (remote.hostId !== last?.hostId || remote.seq !== last.seq)) {
          lastRemoteSnapshotRef.current = { hostId: remote.hostId, seq: remote.seq };
          runtime.applyRemoteSnapshot(remote.snapshot);
        }
      }
    };

    syncHostAndActions();
    if (typeof awareness.on === "function") {
      awareness.on("change", syncHostAndActions);
    }
    return () => {
      if (typeof awareness.off === "function") {
        awareness.off("change", syncHostAndActions);
      }
      if (typeof awareness.setLocalStateField === "function") {
        awareness.setLocalStateField(SIM_STATE_FIELD, null);
      }
    };
  }, [awareness, setIsPhysicsHost]);

  // Boot or restart the Rapier world from the exact Blueprint
  useEffect(() => {
    let cancelled = false;
    let activeRuntime: SimulationRuntime | null = null;
    const groups = groupRefs.current;
    lastRemoteSnapshotRef.current = null;

    const snapshot = JSON.parse(
      JSON.stringify(sceneStateRef.current)
    ) as SceneState;

    void createSimulationRuntime(snapshot).then((runtime) => {
      if (cancelled) {
        runtime.dispose();
        return;
      }
      activeRuntime = runtime;
      runtimeRef.current = runtime;
      lastBodiesVersionRef.current = runtime.bodiesVersion;
      setBodies([...runtime.bodies]);
    });

    return () => {
      cancelled = true;
      runtimeRef.current = null;
      groups.clear();
      activeRuntime?.dispose();
    };
  }, [physicsResetSeq]);

  // Hot-sync blueprint edits into the live Rapier world while in Live Build mode
  useEffect(() => {
    if (!liveSync) return;
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.syncBlueprint(sceneState);
  }, [liveSync, sceneState]);

  useFrame((_, delta) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const isHost = isHostRef.current;
    const looseParts = hasStore ? store.drainLoosePartRequests() : [];
    if (isHost) {
      for (const { id, part } of looseParts) {
        if (part) runtime.spawnLoosePart(id, part);
        else runtime.removeLoosePart(id);
      }
      if (looseParts.some(({ part }) => part)) playRotateSound();
      runtime.step(delta);

      if (awareness) {
        const states =
          typeof awareness.getStates === "function"
            ? awareness.getStates()
            : null;
        if (states && states.size > 1) {
          const now = performance.now();
          if (now - lastBroadcastAtRef.current >= BROADCAST_INTERVAL_MS) {
            lastBroadcastAtRef.current = now;
            broadcastSeqRef.current += 1;
            awareness.setLocalStateField(SIM_STATE_FIELD, {
              hostId: awareness.clientID,
              seq: broadcastSeqRef.current,
              snapshot: runtime.exportSnapshot(),
            });
          }
        }
      }
    }

    if (runtime.bodiesVersion !== lastBodiesVersionRef.current) {
      lastBodiesVersionRef.current = runtime.bodiesVersion;
      setBodies([...runtime.bodies]);
    }

    const signals = runtime.activeSignals;
    const sigKey = Array.from(signals).sort().join("|");
    if (sigKey !== lastSignalKeyRef.current) {
      lastSignalKeyRef.current = sigKey;
      setActiveSignals(new Set(signals));
    }

    const wireSet = runtime.activeWires;
    const wireKey = Array.from(wireSet).sort().join("|");
    if (wireKey !== lastWireKeyRef.current) {
      lastWireKeyRef.current = wireKey;
      setActiveWires(new Set(wireSet));
    }

    const lerpAlpha = Math.min(1, delta * 18);
    const safeDt = Math.max(delta, 1 / 120);
    for (const body of runtime.bodies) {
      const group = groupRefs.current.get(body.id);
      if (!group) continue;

      // Update live speed & travel heading for any articulated RiggedParts inside this body
      const prevPos = prevPositionsRef.current.get(body.id);
      const motion = getMotionRef(body.id);
      const hasSignalRig = body.parts.some((p) =>
        SIGNAL_DRIVEN_RIG_KINDS.has(p.kind)
      );
      if (hasSignalRig) {
        const powered = body.parts.some(
          (p) => SIGNAL_DRIVEN_RIG_KINDS.has(p.kind) && signals.has(p.id)
        );
        const targetSpeed = powered ? 1.5 : 0;
        motion.current.speed = motion.current.speed * 0.75 + targetSpeed * 0.25;
      } else if (prevPos) {
        const vx = (body.position[0] - prevPos[0]) / safeDt;
        const vz = (body.position[2] - prevPos[2]) / safeDt;
        const horizSpeed = Math.hypot(vx, vz);
        motion.current.speed = motion.current.speed * 0.7 + horizSpeed * 0.3;
        if (horizSpeed > 0.25) {
          motion.current.heading = Math.atan2(vx, vz);
        }
      }
      prevPositionsRef.current.set(body.id, [
        body.position[0],
        body.position[1],
        body.position[2],
      ]);

      if (isHost || body.physicsMode !== "dynamic") {
        group.position.set(body.position[0], body.position[1], body.position[2]);
        group.quaternion.set(
          body.quaternion[0],
          body.quaternion[1],
          body.quaternion[2],
          body.quaternion[3]
        );
      } else {
        tempTargetPos.set(body.position[0], body.position[1], body.position[2]);
        tempTargetQuat.set(
          body.quaternion[0],
          body.quaternion[1],
          body.quaternion[2],
          body.quaternion[3]
        );
        group.position.lerp(tempTargetPos, lerpAlpha);
        group.quaternion.slerp(tempTargetQuat, lerpAlpha);
      }
    }
  });

  const registerRef = (id: string, group: THREE.Group | null) => {
    if (group) {
      groupRefs.current.set(id, group);
    } else {
      groupRefs.current.delete(id);
    }
  };

  const handleInteract = (body: SimulatedBody, e: ThreeEvent<MouseEvent>) => {
    // In Live Build mode, let PointerControls handle click/place/erase gestures
    if (liveSync) return;
    const runtime = runtimeRef.current;
    if (!runtime) return;

    if (body.parts.some((p) => INTERACTIVE_CONTROL_KINDS.has(p.kind))) {
      e.stopPropagation();
      if (isHostRef.current) {
        if (
          runtime.activateBodyControl(body.id, [
            e.point.x,
            e.point.y,
            e.point.z,
          ])
        ) {
          playRotateSound();
        }
      } else if (awareness) {
        sendRemoteSimAction(awareness, {
          type: "activate_control",
          bodyId: body.id,
        });
        playRotateSound();
      }
      return;
    }

    if (blastOnClick && isHostRef.current) {
      e.stopPropagation();
      const dx = (body.position[0] - e.point.x) * 4 + (Math.random() - 0.5) * 4;
      const dz = (body.position[2] - e.point.z) * 4 + (Math.random() - 0.5) * 4;
      runtime.pokeBody(body.id, [dx, 14, dz]);
      playRotateSound();
      onBlast?.();
    }
  };

  const playSensorEntries = useMemo<SensorVisualEntry[]>(() => {
    const list: SensorVisualEntry[] = [];
    for (const body of bodies) {
      for (const part of body.parts) {
        list.push({
          id: part.id,
          part,
          worldPosition: [
            body.position[0] + part.localPosition[0],
            body.position[1] + part.localPosition[1],
            body.position[2] + part.localPosition[2],
          ],
          worldQuaternion: body.quaternion,
        });
      }
    }
    return list;
  }, [bodies]);

  return (
    <group name="play_simulation">
      <EnvironmentFieldVisuals field={sceneState.environmentField} />
      {bodies.map((body) => (
        <SimulatedBodyMesh
          key={body.id}
          body={body}
          activeSignals={activeSignals}
          motionRef={getMotionRef(body.id)}
          registerRef={registerRef}
          onInteract={handleInteract}
        />
      ))}
      <SensorVolumes
        sensors={playSensorEntries}
        activeSignals={activeSignals}
        playMode
      />
      {hasStore && (
        <Wires activeSignals={activeSignals} activeWires={activeWires} />
      )}
    </group>
  );
}
