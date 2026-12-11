import { useMemo } from "react";
import * as THREE from "three";
import { Grid } from "@react-three/drei";
import { useLocalState, useSharedState } from "@/stores/editor/useStore";
import { getEnvironmentPreset } from "./environments";

const FLOOR_EXTENT = 240;
const WORLD_DISC_RADIUS = 120;
const SHORE_DISC_RADIUS = 46;
const WATER_DISC_RADIUS = 132;
const WORLD_DISC_Y = -0.502;
const WATER_DISC_Y = -0.534;
const NO_RAYCAST = () => null;

const Background = () => {
  const { bounds } = useSharedState();
  const { symmetry, environment, playMode, workplaneY } = useLocalState();
  const env = getEnvironmentPreset(environment);

  const padGeometry = useMemo(() => {
    if (!bounds) return null;
    const minX = bounds.min[0] - 0.5;
    const maxX = bounds.max[0] + 0.5;
    const minZ = bounds.min[2] - 0.5;
    const maxZ = bounds.max[2] + 0.5;
    const pts = [
      new THREE.Vector3(minX, -0.48, minZ),
      new THREE.Vector3(maxX, -0.48, minZ),
      new THREE.Vector3(maxX, -0.48, maxZ),
      new THREE.Vector3(minX, -0.48, maxZ),
      new THREE.Vector3(minX, -0.48, minZ),
    ];
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [bounds]);

  const padSize = useMemo(() => {
    if (!bounds) return null;
    const width = bounds.max[0] - bounds.min[0] + 1;
    const depth = bounds.max[2] - bounds.min[2] + 1;
    const centerX = (bounds.min[0] + bounds.max[0]) / 2;
    const centerZ = (bounds.min[2] + bounds.max[2]) / 2;
    return { width, depth, centerX, centerZ };
  }, [bounds]);

  const mirrorSpan = padSize ? Math.max(padSize.width, padSize.depth) : 48;
  const mirrorHeight = bounds ? bounds.max[1] - bounds.min[1] + 1 : 24;

  const shoreRadius = env.hasWater ? SHORE_DISC_RADIUS : WORLD_DISC_RADIUS;

  return (
    <group>
      {/* Solid world disc under the raycast floor so builds sit on ground, not void */}
      {env.hasWater && env.waterColor && (
        <mesh
          name="water-disc"
          raycast={NO_RAYCAST}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, WATER_DISC_Y, 0]}
        >
          <circleGeometry args={[WATER_DISC_RADIUS, 64]} />
          <meshStandardMaterial
            color={env.waterColor}
            transparent
            opacity={0.78}
            roughness={0.22}
            metalness={0}
            depthWrite={false}
          />
        </mesh>
      )}
      <mesh
        name="ground-disc"
        raycast={NO_RAYCAST}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, WORLD_DISC_Y, 0]}
        receiveShadow
      >
        <circleGeometry args={[shoreRadius, 64]} />
        <meshStandardMaterial
          color={env.groundColor}
          roughness={0.92}
          metalness={0}
        />
      </mesh>

      {/* Large shadow-receiving & raycastable ground floor at y = -0.5 */}
      <mesh
        name="ground"
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.5, 0]}
        receiveShadow
      >
        <planeGeometry args={[FLOOR_EXTENT, FLOOR_EXTENT]} />
        <shadowMaterial transparent opacity={0.18} />
      </mesh>

      {/* Infinite fading studio grid (purely visual — never intercept ground raycasts) */}
      <Grid
        raycast={NO_RAYCAST}
        position={[0.5, -0.495, 0.5]}
        args={[FLOOR_EXTENT, FLOOR_EXTENT]}
        cellSize={1}
        cellThickness={0.6}
        cellColor={env.gridCellColor}
        sectionSize={8}
        sectionThickness={1.2}
        sectionColor={env.gridSectionColor}
        fadeDistance={85}
        fadeStrength={1.6}
        infiniteGrid
      />

      {/* Optional baseplate tint & crisp border when finite WorldBounds is active */}
      {padSize && (
        <mesh
          raycast={NO_RAYCAST}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[padSize.centerX, -0.498, padSize.centerZ]}
          receiveShadow
        >
          <planeGeometry args={[padSize.width, padSize.depth]} />
          <meshStandardMaterial
            color={env.padFillColor}
            transparent
            opacity={0.32}
            roughness={0.95}
          />
        </mesh>
      )}
      {padGeometry && (
        <lineLoop raycast={NO_RAYCAST} geometry={padGeometry}>
          <lineBasicMaterial
            color={env.padBorderColor}
            transparent
            opacity={0.75}
          />
        </lineLoop>
      )}

      {/* Elevated Workplane (Intentional Depth Slice when workplaneY > 0) */}
      {!playMode && workplaneY > 0 && (
        <group position={[0, workplaneY - 0.5, 0]}>
          <mesh name="workplane" rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[FLOOR_EXTENT, FLOOR_EXTENT]} />
            <meshBasicMaterial
              color="#3B82F6"
              transparent
              opacity={0.05}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <Grid
            raycast={NO_RAYCAST}
            position={[0.5, 0.005, 0.5]}
            args={[padSize ? padSize.width : 48, padSize ? padSize.depth : 48]}
            cellSize={1}
            cellThickness={0.7}
            cellColor="#60A5FA"
            sectionSize={4}
            sectionThickness={1.25}
            sectionColor="#2563EB"
            fadeDistance={42}
            fadeStrength={1.8}
          />
        </group>
      )}

      {/* Visual Symmetry Mirror Planes (purely visual — never block clicks through center) */}
      {!playMode && symmetry.x && (
        <mesh
          raycast={NO_RAYCAST}
          position={[0, mirrorHeight / 2 - 0.5, 0]}
          rotation={[0, Math.PI / 2, 0]}
        >
          <planeGeometry args={[mirrorSpan, mirrorHeight]} />
          <meshBasicMaterial
            color="#3B82F6"
            transparent
            opacity={0.08}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
      {!playMode && symmetry.z && (
        <mesh
          raycast={NO_RAYCAST}
          position={[0, mirrorHeight / 2 - 0.5, 0]}
        >
          <planeGeometry args={[mirrorSpan, mirrorHeight]} />
          <meshBasicMaterial
            color="#EC4899"
            transparent
            opacity={0.08}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
};

export default Background;
