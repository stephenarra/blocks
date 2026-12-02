import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  getPartSensorConfig,
  isVisualSensorPartKind,
  type Part,
  type Position,
  type QuarterTurn,
} from "@blocks/core";
import { quarterTurnToRadians } from "./parts/geometries";

export interface SensorVisualEntry {
  id: string;
  part: Pick<Part, "kind" | "position" | "rotation" | "props">;
  /** Optional override world position (used in Play / Gauntlet moving bodies) */
  worldPosition?: Position;
  /** Optional override world quaternion (used in Play / Gauntlet moving bodies) */
  worldQuaternion?: [number, number, number, number];
}

const TARGET_COLORS: Record<string, string> = {
  rival: "#F43F5E",
  ground: "#F59E0B",
  wall: "#A855F7",
  any: "#38BDF8",
};

const SensorVolumeItem = ({
  entry,
  tripped,
  playMode,
}: {
  entry: SensorVisualEntry;
  tripped: boolean;
  playMode: boolean;
}) => {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const cfg = useMemo(() => getPartSensorConfig(entry.part), [entry.part]);
  const baseColor = TARGET_COLORS[cfg.target] ?? "#38BDF8";
  const activeColor = tripped ? "#FDE047" : baseColor;

  const partEuler = useMemo(
    () => quarterTurnToRadians(entry.part.rotation as QuarterTurn),
    [entry.part.rotation]
  );

  useFrame(({ clock }) => {
    if (!matRef.current) return;
    if (tripped && playMode) {
      const flash = 0.28 + Math.abs(Math.sin(clock.getElapsedTime() * 11)) * 0.28;
      matRef.current.opacity = flash;
    } else {
      matRef.current.opacity = playMode ? 0.14 : 0.22;
    }
  });

  const pos = entry.worldPosition ?? (entry.part.position as Position);
  const isDirectionalCone = cfg.fov < 355 && entry.part.kind === "proximity_eye";

  const coneRadius = useMemo(() => {
    const halfRad = ((Math.min(160, cfg.fov) * 0.5) * Math.PI) / 180;
    return Math.max(0.35, Math.tan(halfRad) * cfg.range);
  }, [cfg.fov, cfg.range]);

  return (
    <group
      position={pos}
      quaternion={entry.worldQuaternion}
    >
      <group rotation={partEuler}>
        {isDirectionalCone ? (
          // Cone points along local -Z (forward); ConeGeometry tip is +Y so rotateX(-PI/2) places tip at origin extending to -Z
          <group position={[0, 0, -cfg.range * 0.5]} rotation={[-Math.PI / 2, 0, 0]}>
            <mesh raycast={() => null}>
              <coneGeometry args={[coneRadius, cfg.range, 20, 1, true]} />
              <meshBasicMaterial
                ref={matRef}
                color={activeColor}
                transparent
                opacity={playMode ? 0.16 : 0.24}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            {/* Crisp rim ring at the far edge of the sensor cone */}
            <mesh position={[0, -cfg.range * 0.5, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
              <ringGeometry args={[Math.max(0.1, coneRadius - 0.08), coneRadius, 24]} />
              <meshBasicMaterial
                color={activeColor}
                transparent
                opacity={tripped ? 0.85 : 0.45}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
          </group>
        ) : entry.part.kind === "tilt_sensor" ? (
          // Tilt horizon gyro ring
          <mesh rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
            <ringGeometry args={[0.9, 1.15, 24]} />
            <meshBasicMaterial
              ref={matRef}
              color={activeColor}
              transparent
              opacity={playMode ? 0.2 : 0.3}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        ) : entry.part.kind === "altitude_sensor" ? (
          // Horizontal altitude threshold halo
          <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
            <ringGeometry args={[1.1, 1.35, 24]} />
            <meshBasicMaterial
              ref={matRef}
              color={activeColor}
              transparent
              opacity={playMode ? 0.2 : 0.3}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        ) : (
          // Omnidirectional trigger bubble (touch_bumper / pressure_plate)
          <mesh raycast={() => null}>
            <sphereGeometry args={[cfg.range, 18, 14]} />
            <meshBasicMaterial
              ref={matRef}
              color={activeColor}
              transparent
              opacity={playMode ? 0.14 : 0.22}
              wireframe={false}
              depthWrite={false}
            />
          </mesh>
        )}
      </group>
    </group>
  );
};

export interface SensorVolumesProps {
  sensors: readonly SensorVisualEntry[];
  activeSignals?: ReadonlySet<string>;
  playMode?: boolean;
}

/**
 * Renders translucent 3D sensor cones & trigger volumes.
 * - In Edit Mode: pass hovered/selected sensors (or all sensors in Wire Mode).
 * - In Play Mode: renders softly and flashes bright yellow-white when tripped.
 */
export default function SensorVolumes({
  sensors,
  activeSignals,
  playMode = false,
}: SensorVolumesProps) {
  const visualSensors = useMemo(
    () => sensors.filter((s) => isVisualSensorPartKind(s.part.kind)),
    [sensors]
  );

  if (visualSensors.length === 0) return null;

  return (
    <group name="sensor_volumes">
      {visualSensors.map((entry) => (
        <SensorVolumeItem
          key={entry.id}
          entry={entry}
          tripped={Boolean(activeSignals?.has(entry.id))}
          playMode={playMode}
        />
      ))}
    </group>
  );
}
