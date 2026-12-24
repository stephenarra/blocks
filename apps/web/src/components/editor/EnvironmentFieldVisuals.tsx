import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { EnvironmentField, EnvironmentZone, Position } from "@blocks/core";

/**
 * Volumetric 3D EnvironmentField Visualizers.
 *
 * Makes invisible forces immediately readable at a glance:
 * - `wind_tunnel` / global wind: animated flowing wind ribbons showing direction & speed
 * - `updraft`: rising glowing thermal particles + translucent vertical column
 * - `ice_patch`: glossy frosted crystalline sheen pad
 * - `water_plane`: shimmering translucent buoyancy surface with animated wave bob
 * - `low_gravity`: rising violet anti-gravity motes + translucent field ring
 */

const WindTunnelVisual = ({ zone }: { zone: EnvironmentZone }) => {
  const groupRef = useRef<THREE.Group>(null);
  const vecX = zone.vector?.[0] ?? 12;
  const vecY = zone.vector?.[1] ?? 0;
  const vecZ = zone.vector?.[2] ?? 0;
  const speed = Math.max(2, Math.hypot(vecX, vecY, vecZ));

  const dir = useMemo(
    () => new THREE.Vector3(vecX, vecY, vecZ).normalize(),
    [vecX, vecY, vecZ]
  );

  const quat = useMemo(
    () =>
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        dir
      ),
    [dir]
  );

  const [hx, hy, hz] = zone.halfExtents;
  const span = Math.max(hx, hz) * 2;
  const seeds = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => ({
        phase: (i / 12) * span,
        y: ((i * 1.37) % 1) * hy * 1.6 - hy * 0.8,
        cross: (((i * 2.13) % 1) * 2 - 1) * Math.min(hx, hz) * 0.85,
      })),
    [span, hx, hy, hz]
  );

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    const children = groupRef.current.children;
    for (let i = 0; i < children.length; i++) {
      const mesh = children[i];
      const s = seeds[i];
      if (!mesh || !s) continue;
      const travel = (((s.phase + t * speed * 0.7) % span) + span) % span - span * 0.5;
      mesh.position.set(
        dir.x * travel + dir.z * s.cross,
        s.y,
        dir.z * travel - dir.x * s.cross
      );
    }
  });

  return (
    <group position={zone.center} name={`env_zone:${zone.id}`}>
      {/* Subtle translucent wind volume bounds */}
      <mesh raycast={() => null}>
        <boxGeometry args={[hx * 2, hy * 2, hz * 2]} />
        <meshBasicMaterial
          color="#38BDF8"
          transparent
          opacity={0.07}
          depthWrite={false}
        />
      </mesh>
      <group ref={groupRef}>
        {seeds.map((_, i) => (
          <mesh key={i} quaternion={quat} raycast={() => null}>
            <cylinderGeometry args={[0.04, 0.04, 2.2, 6]} />
            <meshBasicMaterial color="#7DD3FC" transparent opacity={0.62} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

const UpdraftVisual = ({ zone }: { zone: EnvironmentZone }) => {
  const particlesRef = useRef<THREE.Group>(null);
  const [hx, hy, hz] = zone.halfExtents;
  const radius = Math.max(hx, hz);
  const height = hy * 2;
  const speed = Math.max(3, (zone.intensity ?? 18) * 0.25);

  const seeds = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const angle = (i / 14) * Math.PI * 2 + i * 0.7;
        const r = radius * (0.25 + ((i * 0.37) % 0.65));
        return {
          x: Math.cos(angle) * r,
          z: Math.sin(angle) * r,
          phase: (i / 14) * height,
        };
      }),
    [radius, height]
  );

  useFrame(({ clock }) => {
    if (!particlesRef.current) return;
    const t = clock.getElapsedTime();
    const children = particlesRef.current.children;
    for (let i = 0; i < children.length; i++) {
      const m = children[i];
      const s = seeds[i];
      if (!m || !s) continue;
      const y = ((s.phase + t * speed) % height) - hy;
      m.position.set(s.x, y, s.z);
    }
  });

  return (
    <group position={zone.center} name={`env_zone:${zone.id}`}>
      <mesh raycast={() => null}>
        <cylinderGeometry args={[radius, radius, height, 20, 1, true]} />
        <meshBasicMaterial
          color="#34D399"
          transparent
          opacity={0.11}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <group ref={particlesRef}>
        {seeds.map((_, i) => (
          <mesh key={i} raycast={() => null}>
            <coneGeometry args={[0.12, 0.45, 6]} />
            <meshBasicMaterial color="#6EE7B7" transparent opacity={0.75} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

const IcePatchVisual = ({ zone }: { zone: EnvironmentZone }) => {
  const [hx, , hz] = zone.halfExtents;
  return (
    <group position={[zone.center[0], zone.center[1] - zone.halfExtents[1] + 0.04, zone.center[2]]} name={`env_zone:${zone.id}`}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[hx * 2, hz * 2]} />
        <meshStandardMaterial
          color="#BAE6FD"
          emissive="#38BDF8"
          emissiveIntensity={0.22}
          roughness={0.08}
          metalness={0.25}
          transparent
          opacity={0.68}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} raycast={() => null}>
        <ringGeometry args={[Math.min(hx, hz) * 0.85, Math.min(hx, hz) * 0.96, 28]} />
        <meshBasicMaterial color="#E0F2FE" transparent opacity={0.65} />
      </mesh>
    </group>
  );
};

const WaterPlaneVisual = ({ zone }: { zone: EnvironmentZone }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const [hx, hy, hz] = zone.halfExtents;
  const surfaceY = zone.center[1] + hy;

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    meshRef.current.position.y = surfaceY + Math.sin(clock.getElapsedTime() * 2.4) * 0.06;
  });

  return (
    <group name={`env_zone:${zone.id}`}>
      <mesh
        ref={meshRef}
        position={[zone.center[0], surfaceY, zone.center[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={() => null}
      >
        <planeGeometry args={[hx * 2, hz * 2]} />
        <meshStandardMaterial
          color="#0284C7"
          emissive="#0EA5E9"
          emissiveIntensity={0.25}
          roughness={0.12}
          metalness={0.2}
          transparent
          opacity={0.52}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
};

const LowGravityVisual = ({ zone }: { zone: EnvironmentZone }) => {
  const motesRef = useRef<THREE.Group>(null);
  const [hx, hy, hz] = zone.halfExtents;
  const radius = Math.max(hx, hz);
  const height = hy * 2;

  const seeds = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const angle = (i / 12) * Math.PI * 2;
        const r = radius * (0.3 + ((i * 0.43) % 0.65));
        return {
          x: Math.cos(angle) * r,
          z: Math.sin(angle) * r,
          phase: (i / 12) * height,
        };
      }),
    [radius, height]
  );

  useFrame(({ clock }) => {
    if (!motesRef.current) return;
    const t = clock.getElapsedTime();
    const children = motesRef.current.children;
    for (let i = 0; i < children.length; i++) {
      const m = children[i];
      const s = seeds[i];
      if (!m || !s) continue;
      const y = ((s.phase + t * 1.1) % height) - hy;
      m.position.set(s.x, y, s.z);
    }
  });

  return (
    <group position={zone.center} name={`env_zone:${zone.id}`}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -hy + 0.08, 0]} raycast={() => null}>
        <ringGeometry args={[radius * 0.88, radius, 32]} />
        <meshBasicMaterial
          color="#C084FC"
          transparent
          opacity={0.55}
          side={THREE.DoubleSide}
        />
      </mesh>
      <group ref={motesRef}>
        {seeds.map((_, i) => (
          <mesh key={i} raycast={() => null}>
            <octahedronGeometry args={[0.14, 0]} />
            <meshBasicMaterial color="#D8B4FE" transparent opacity={0.75} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

const GlobalWindStreaks = ({ wind }: { wind: Position }) => {
  const speed = Math.hypot(wind[0], wind[1], wind[2]);
  const groupRef = useRef<THREE.Group>(null);
  const dir = useMemo(
    () =>
      speed > 0.2
        ? new THREE.Vector3(wind[0], wind[1], wind[2]).normalize()
        : new THREE.Vector3(1, 0, 0),
    [wind, speed]
  );
  const quat = useMemo(
    () =>
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        dir
      ),
    [dir]
  );
  const seeds = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => ({
        offset: ((i * 2.7) % 20) - 10,
        y: 1.2 + (i % 4) * 2.0,
        cross: ((i * 3.9) % 16) - 8,
      })),
    []
  );

  useFrame(({ clock }) => {
    if (!groupRef.current || speed <= 0.2) return;
    const t = clock.getElapsedTime();
    const children = groupRef.current.children;
    for (let i = 0; i < children.length; i++) {
      const m = children[i];
      const s = seeds[i];
      if (!m || !s) continue;
      const travel = (((s.offset + t * speed * 0.8) % 20) + 20) % 20 - 10;
      m.position.set(
        dir.x * travel + dir.z * s.cross,
        s.y,
        dir.z * travel - dir.x * s.cross
      );
    }
  });

  if (speed <= 0.2) return null;

  return (
    <group ref={groupRef} name="global_wind_streaks">
      {seeds.map((_, i) => (
        <mesh key={i} quaternion={quat} raycast={() => null}>
          <cylinderGeometry args={[0.03, 0.03, 2.0, 6]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.38} />
        </mesh>
      ))}
    </group>
  );
};

export interface EnvironmentFieldVisualsProps {
  field: EnvironmentField | null | undefined;
}

export default function EnvironmentFieldVisuals({
  field,
}: EnvironmentFieldVisualsProps) {
  if (!field) return null;

  return (
    <group name="environment_field_visuals">
      <GlobalWindStreaks wind={field.wind} />
      {typeof field.waterLevel === "number" && (
        <mesh
          position={[0, field.waterLevel, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          raycast={() => null}
        >
          <planeGeometry args={[60, 60]} />
          <meshStandardMaterial
            color="#0284C7"
            roughness={0.15}
            metalness={0.2}
            transparent
            opacity={0.42}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {field.zones.map((zone) => {
        switch (zone.kind) {
          case "wind_tunnel":
            return <WindTunnelVisual key={zone.id} zone={zone} />;
          case "updraft":
            return <UpdraftVisual key={zone.id} zone={zone} />;
          case "ice_patch":
            return <IcePatchVisual key={zone.id} zone={zone} />;
          case "water_plane":
            return <WaterPlaneVisual key={zone.id} zone={zone} />;
          case "low_gravity":
            return <LowGravityVisual key={zone.id} zone={zone} />;
          default:
            return null;
        }
      })}
    </group>
  );
}
