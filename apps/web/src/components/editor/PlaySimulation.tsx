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
import Wires from "./Wires";

interface PlaySimulationProps {
  sceneState: SceneState;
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

const SimulatedBodyMesh = ({
  body,
  registerRef,
  onInteract,
}: {
  body: SimulatedBody;
  registerRef: (id: string, group: THREE.Group | null) => void;
  onInteract: (body: SimulatedBody, e: ThreeEvent<MouseEvent>) => void;
}) => {
  const items = useMemo<CubeRenderItem[]>(
    () =>
      body.parts.map((part) => ({
        id: part.id,
        position: part.localPosition,
        color: part.color,
        material: part.material,
        kind: part.kind,
        rotation: part.rotation,
        scale: part.scale,
      })),
    [body.parts]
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
      <CubesRenderer data={items} />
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
  const fallbackLocalState = useMemo(() => ({ physicsResetSeq: 0 }), []);
  const localSnap = useSnapshot(hasStore ? store.localState : fallbackLocalState);
  const physicsResetSeq = (localSnap.physicsResetSeq ?? 0) + resetSeq;
  const setIsPhysicsHost = hasStore ? store.actions.setIsPhysicsHost : null;

  const runtimeRef = useRef<SimulationRuntime | null>(null);
  const sceneStateRef = useRef<SceneState>(sceneState);
  sceneStateRef.current = sceneState;

  const groupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const lastBodiesVersionRef = useRef<number>(0);
  const lastSignalKeyRef = useRef<string>("");

  const isHostRef = useRef<boolean>(true);
  const lastBroadcastAtRef = useRef<number>(0);
  const broadcastSeqRef = useRef<number>(0);
  const lastRemoteSnapshotSeqRef = useRef<number>(-1);
  const lastPeerActionByClientRef = useRef<Map<number, number>>(new Map());

  const [bodies, setBodies] = useState<readonly SimulatedBody[]>([]);
  const [activeSignals, setActiveSignals] = useState<ReadonlySet<string>>(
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
        if (remote && remote.seq !== lastRemoteSnapshotSeqRef.current) {
          lastRemoteSnapshotSeqRef.current = remote.seq;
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
    lastRemoteSnapshotSeqRef.current = -1;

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

  useFrame((_, delta) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const isHost = isHostRef.current;
    if (isHost) {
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

    const lerpAlpha = Math.min(1, delta * 18);
    for (const body of runtime.bodies) {
      const group = groupRefs.current.get(body.id);
      if (!group) continue;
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
    const runtime = runtimeRef.current;
    if (!runtime) return;

    if (body.parts.some((p) => INTERACTIVE_CONTROL_KINDS.has(p.kind))) {
      e.stopPropagation();
      if (isHostRef.current) {
        if (runtime.activateBodyControl(body.id)) {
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

  return (
    <group name="play_simulation">
      {bodies.map((body) => (
        <SimulatedBodyMesh
          key={body.id}
          body={body}
          registerRef={registerRef}
          onInteract={handleInteract}
        />
      ))}
      {hasStore && <Wires activeSignals={activeSignals} />}
    </group>
  );
}
