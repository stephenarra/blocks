import React, { useMemo } from "react";
import type * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import type { Part, Position } from "@blocks/core";
import { getDecalTexture } from "@/components/editor/parts/decals";
import { quarterTurnToRadians } from "@/components/editor/parts/geometries";
import {
  resolvePartGeometry,
  resolvePartMaterialProps,
  type VisualStyle,
} from "./partVisuals";

const NO_RAYCAST = () => null;

export interface PartMeshProps {
  part: Part;
  position?: Position;
  style?: VisualStyle;
  geometry?: THREE.BufferGeometry;
  ghost?: boolean;
  highlighted?: boolean;
  thrusterFiring?: boolean;
  opacity?: number;
  transparent?: boolean;
  emissiveOverride?: string;
  emissiveIntensity?: number;
  scale?: number | [number, number, number];
  showDecals?: boolean;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onContextMenu?: (e: ThreeEvent<MouseEvent>) => void;
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void;
}

export const PartMesh: React.FC<PartMeshProps> = ({
  part,
  position,
  style = "studio",
  geometry,
  ghost = false,
  highlighted = false,
  thrusterFiring = false,
  opacity,
  transparent,
  emissiveOverride,
  emissiveIntensity,
  scale,
  showDecals = true,
  onClick,
  onContextMenu,
  onPointerOver,
  onPointerOut,
}) => {
  const shape = geometry ?? resolvePartGeometry(part.kind, style);

  const rotation = useMemo(
    () => quarterTurnToRadians(part.rotation),
    [part.rotation]
  );

  const decalTexture = useMemo(
    () => (showDecals && !ghost && part.decal ? getDecalTexture(part.decal) : null),
    [showDecals, ghost, part.decal]
  );

  const materialProps = resolvePartMaterialProps(part, style, {
    geometry: shape,
    ghost,
    highlighted,
    opacity,
    transparent,
    emissiveOverride,
    emissiveIntensity,
  });

  const isBoosterXl = part.kind === "booster_xl";
  const plumeColor =
    typeof part.props?.plumeColor === "string"
      ? part.props.plumeColor
      : isBoosterXl
        ? part.color || "#38BDF8"
        : "#FDBA74";

  const castAndReceive = !ghost && !materialProps.transparent;

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh
        geometry={shape}
        castShadow={castAndReceive}
        receiveShadow={castAndReceive}
        raycast={ghost ? NO_RAYCAST : undefined}
        onClick={onClick}
        onContextMenu={onContextMenu}
        onPointerOver={onPointerOver}
        onPointerOut={onPointerOut}
      >
        <meshStandardMaterial {...materialProps} />
      </mesh>

      {decalTexture && (
        <mesh raycast={NO_RAYCAST}>
          <boxGeometry args={[1.018, 1.018, 1.018]} />
          <meshStandardMaterial
            map={decalTexture}
            transparent
            alphaTest={0.05}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}

      {highlighted && !ghost && (
        <mesh raycast={NO_RAYCAST}>
          <boxGeometry args={[1.14, 1.14, 1.14]} />
          <meshBasicMaterial
            color="#F59E0B"
            wireframe
            transparent
            opacity={0.9}
          />
        </mesh>
      )}

      {(part.kind === "thruster" || isBoosterXl) && thrusterFiring && !ghost && (
        <mesh
          position={[0, 0, isBoosterXl ? 1.15 : 0.95]}
          rotation={[Math.PI / 2, 0, 0]}
          raycast={NO_RAYCAST}
        >
          <coneGeometry
            args={isBoosterXl ? [0.42, 1.6, 12] : [0.32, 1.15, 10]}
          />
          <meshBasicMaterial color={plumeColor} transparent opacity={0.92} />
        </mesh>
      )}
    </group>
  );
};
