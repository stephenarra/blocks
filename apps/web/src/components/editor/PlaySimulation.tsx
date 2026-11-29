import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import type { SceneState } from "@blocks/core";
import {
  createSimulationRuntime,
  type SimulatedBody,
  type SimulationRuntime,
} from "@/simulation";
import { playStampSound } from "@/lib/sound";
import { CubesRenderer, type CubeRenderItem } from "./Cubes";

interface PlaySimulationProps {
  sceneState: SceneState;
}

const SimulatedBodyMesh = ({
  body,
  registerRef,
  onPoke,
}: {
  body: SimulatedBody;
  registerRef: (id: string, group: THREE.Group | null) => void;
  onPoke: (id: string) => void;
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
      onClick={(e) => {
        e.stopPropagation();
        onPoke(body.id);
      }}
    >
      <CubesRenderer data={items} />
    </group>
  );
};

/**
 * Ephemeral 60fps Rapier physics renderer for Play Mode.
 * Unmounting cleanly disposes the WASM world and leaves Edit state untouched.
 */
export default function PlaySimulation({ sceneState }: PlaySimulationProps) {
  const runtimeRef = useRef<SimulationRuntime | null>(null);
  const groupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const [bodies, setBodies] = useState<readonly SimulatedBody[]>([]);

  useEffect(() => {
    let cancelled = false;
    let activeRuntime: SimulationRuntime | null = null;
    const groups = groupRefs.current;

    // Deep-snapshot the SceneState at the moment Play starts (safe for Valtio snapshots)
    const snapshot = JSON.parse(JSON.stringify(sceneState)) as SceneState;

    void createSimulationRuntime(snapshot).then((runtime) => {
      if (cancelled) {
        runtime.dispose();
        return;
      }
      activeRuntime = runtime;
      runtimeRef.current = runtime;
      setBodies(runtime.bodies);
    });

    return () => {
      cancelled = true;
      runtimeRef.current = null;
      groups.clear();
      activeRuntime?.dispose();
    };
  }, [sceneState]);

  useFrame((_, delta) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    runtime.step(delta);

    for (const body of runtime.bodies) {
      const group = groupRefs.current.get(body.id);
      if (!group) continue;
      group.position.set(body.position[0], body.position[1], body.position[2]);
      group.quaternion.set(
        body.quaternion[0],
        body.quaternion[1],
        body.quaternion[2],
        body.quaternion[3]
      );
    }
  });

  const registerRef = (id: string, group: THREE.Group | null) => {
    if (group) {
      groupRefs.current.set(id, group);
    } else {
      groupRefs.current.delete(id);
    }
  };

  const handlePoke = (id: string) => {
    runtimeRef.current?.pokeBody(id, [
      (Math.random() - 0.5) * 4,
      9,
      (Math.random() - 0.5) * 4,
    ]);
    playStampSound();
  };

  return (
    <group name="play_simulation">
      {bodies.map((body) => (
        <SimulatedBodyMesh
          key={body.id}
          body={body}
          registerRef={registerRef}
          onPoke={handlePoke}
        />
      ))}
    </group>
  );
}
