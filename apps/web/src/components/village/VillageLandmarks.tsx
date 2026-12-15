import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  deriveVillageLandmarks,
  gridToWorldXZ,
  type VillageLandmark,
  type VillageWorld,
} from "@blocks/core";
import type { VillageField } from "./villageField";
import { buildLandmarkKit } from "./landmarkKit";
import { createInkHullMaterial, createWatercolorMaterial } from "./watercolor3D";

const NO_RAYCAST: THREE.Object3D["raycast"] = () => undefined;

const FIREFLY_OFFSETS: Array<{ radius: number; height: number; speed: number; phase: number }> = [
  { radius: 0.34, height: 0.52, speed: 1.15, phase: 0 },
  { radius: 0.28, height: 0.74, speed: -0.92, phase: 2.1 },
  { radius: 0.38, height: 0.42, speed: 0.78, phase: 4.2 },
];

const LANTERN_POS: Record<VillageLandmark["kind"], [number, number, number]> = {
  mossy_waystone: [0, 0.56, 0.12],
  hollow_oak: [0, 0.38, 0.25],
  old_apiary: [0, 0.48, 0.14],
};

function LandmarkInstance({
  landmark,
  wx,
  wy,
  wz,
  geometry,
  paintMaterial,
  inkMaterial,
  lanternGeo,
  moteGeo,
  ringGeo,
  dormantRingMat,
  awakenedRingMat,
  lanternOnMat,
  lanternOffMat,
  moteMat,
}: {
  landmark: VillageLandmark;
  wx: number;
  wy: number;
  wz: number;
  geometry: THREE.BufferGeometry;
  paintMaterial: THREE.Material;
  inkMaterial: THREE.Material;
  lanternGeo: THREE.SphereGeometry;
  moteGeo: THREE.SphereGeometry;
  ringGeo: THREE.RingGeometry;
  dormantRingMat: THREE.MeshBasicMaterial;
  awakenedRingMat: THREE.MeshBasicMaterial;
  lanternOnMat: THREE.MeshStandardMaterial;
  lanternOffMat: THREE.MeshStandardMaterial;
  moteMat: THREE.MeshBasicMaterial;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const moteRefs = useRef<Array<THREE.Mesh | null>>([]);
  const phase = (landmark.gx * 7 + landmark.gz * 13) * 0.6;
  const yaw = ((landmark.gx * 19 + landmark.gz * 31) % 4) * (Math.PI / 2) * 0.35 - 0.3;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (ringRef.current) {
      const pulse = landmark.connected
        ? 1 + Math.sin(t * 1.6 + phase) * 0.03
        : 0.94 + Math.sin(t * 2.3 + phase) * 0.07;
      ringRef.current.scale.setScalar(pulse);
    }
    if (landmark.connected) {
      FIREFLY_OFFSETS.forEach((spec, idx) => {
        const mote = moteRefs.current[idx];
        if (!mote) return;
        const a = t * spec.speed + spec.phase + phase;
        mote.position.set(
          Math.cos(a) * spec.radius,
          spec.height + Math.sin(t * 2.1 + spec.phase) * 0.07,
          Math.sin(a) * spec.radius
        );
      });
    }
  });

  const lanternPos = LANTERN_POS[landmark.kind];

  return (
    <group
      name={`village-landmark-${landmark.kind}`}
      position={[wx, wy, wz]}
      rotation={[0, yaw, 0]}
      raycast={NO_RAYCAST}
    >
      <mesh
        geometry={geometry}
        material={paintMaterial}
        castShadow
        receiveShadow
        raycast={NO_RAYCAST}
      />
      <mesh
        geometry={geometry}
        material={inkMaterial}
        raycast={NO_RAYCAST}
      />
      {/* Recessed lantern / hearth glow */}
      <mesh
        geometry={lanternGeo}
        material={landmark.connected ? lanternOnMat : lanternOffMat}
        position={lanternPos}
        raycast={NO_RAYCAST}
      />
      {/* Ground aura: subtle pale invitation while dormant, warm amber when awakened */}
      <mesh
        ref={ringRef}
        geometry={ringGeo}
        material={landmark.connected ? awakenedRingMat : dormantRingMat}
        position={[0, 0.03, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={3}
        raycast={NO_RAYCAST}
      />
      {/* Gentle golden motes / bees when awakened */}
      {landmark.connected
        ? FIREFLY_OFFSETS.map((spec, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                moteRefs.current[idx] = el;
              }}
              geometry={moteGeo}
              material={moteMat}
              position={[spec.radius, spec.height, 0]}
              raycast={NO_RAYCAST}
            />
          ))
        : null}
    </group>
  );
}

export function VillageLandmarks({
  world,
  field,
}: {
  world: VillageWorld;
  field: VillageField;
}) {
  const landmarks = useMemo(() => deriveVillageLandmarks(world), [world]);
  const kit = useMemo(() => buildLandmarkKit(), []);

  const shared = useMemo(() => {
    const paint = createWatercolorMaterial();
    const ink = createInkHullMaterial({ thickness: 0.9 });
    const paintMaterial = paint.material;
    const inkMaterial = ink.material;
    const lanternGeo = new THREE.SphereGeometry(0.042, 10, 8);
    const moteGeo = new THREE.SphereGeometry(0.022, 6, 6);
    const ringGeo = new THREE.RingGeometry(0.38, 0.5, 36);
    const dormantRingMat = new THREE.MeshBasicMaterial({
      color: "#d9e2c4",
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const awakenedRingMat = new THREE.MeshBasicMaterial({
      color: "#f2c668",
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const lanternOnMat = new THREE.MeshStandardMaterial({
      color: "#ffe7a3",
      emissive: "#ffb347",
      emissiveIntensity: 2.1,
      roughness: 0.25,
      toneMapped: false,
    });
    const lanternOffMat = new THREE.MeshStandardMaterial({
      color: "#7a746c",
      roughness: 0.88,
      metalness: 0,
    });
    const moteMat = new THREE.MeshBasicMaterial({
      color: "#ffe99e",
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      toneMapped: false,
    });
    return {
      paintMaterial,
      inkMaterial,
      lanternGeo,
      moteGeo,
      ringGeo,
      dormantRingMat,
      awakenedRingMat,
      lanternOnMat,
      lanternOffMat,
      moteMat,
      dispose: () => {
        paintMaterial.dispose();
        inkMaterial.dispose();
        lanternGeo.dispose();
        moteGeo.dispose();
        ringGeo.dispose();
        dormantRingMat.dispose();
        awakenedRingMat.dispose();
        lanternOnMat.dispose();
        lanternOffMat.dispose();
        moteMat.dispose();
      },
    };
  }, []);

  useEffect(() => {
    return () => {
      kit.dispose();
      shared.dispose();
    };
  }, [kit, shared]);

  if (landmarks.length === 0) return null;

  return (
    <group name="village-landmarks">
      {landmarks.map((landmark) => {
        const [wx, wz] = gridToWorldXZ(
          landmark.gx,
          landmark.gz,
          world.width,
          world.height
        );
        const wy = field.sampleHeight(wx, wz);
        return (
          <LandmarkInstance
            key={landmark.id}
            landmark={landmark}
            wx={wx}
            wy={wy}
            wz={wz}
            geometry={kit.byKind[landmark.kind]}
            paintMaterial={shared.paintMaterial}
            inkMaterial={shared.inkMaterial}
            lanternGeo={shared.lanternGeo}
            moteGeo={shared.moteGeo}
            ringGeo={shared.ringGeo}
            dormantRingMat={shared.dormantRingMat}
            awakenedRingMat={shared.awakenedRingMat}
            lanternOnMat={shared.lanternOnMat}
            lanternOffMat={shared.lanternOffMat}
            moteMat={shared.moteMat}
          />
        );
      })}
    </group>
  );
}
