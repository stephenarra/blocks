import { getWorkshopPartFinish } from "@/components/workshop/partFinish";
import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import {
  getLiteSockets,
  getProvingTrial,
  LITE_PART_SPECS,
  type ContraptionDiagnostics,
  type LitePartKind,
  type LiteSocket,
  type Part,
  type Position,
  type ProvingTrialId,
  type TrialEnvironment,
} from "@blocks/core";
import { Starfield } from "@/components/workshop/Starfield";
import { getConnectedGeometries } from "@/components/editor/parts/connectedGeometries";
import { getDecalTexture } from "@/components/editor/parts/decals";
import { quarterTurnToRadians } from "@/components/editor/parts/geometries";
import {
  ProvingGroundSimulation,
  type PilotControls,
  type ProvingSimSnapshot,
  type WindmillPose,
} from "@/simulation/provingGroundSim";

import { getLitePartGeometry } from "./litePartGeometries";
import { TrialParticles } from "./TrialParticles";

const NO_RAYCAST = () => null;
const TAP_SLOP_PX = 8;

export type LiteCameraView = "pad" | "scout";

export interface LiteCanvasProps {
  spaceflight: boolean;
  trialId: ProvingTrialId;
  environment: TrialEnvironment;
  phase: "build" | "run";
  cameraView: LiteCameraView;
  parts: Record<string, Part>;
  diagnostics: ContraptionDiagnostics;
  activePartKind: LitePartKind;
  removeMode: boolean;
  mirrorX: boolean;
  runNonce: number;
  previousRoute?: Position[];
  completedRoute?: Position[];
  highlightedPartIds?: readonly string[];
  pilotControlsRef: React.MutableRefObject<PilotControls>;
  onSnapSocket: (socket: LiteSocket) => void;
  onRemovePart: (partId: string) => void;
  onSimSnapshot: (snap: ProvingSimSnapshot) => void;
}

const PartMesh: React.FC<{
  part: Part;
  position: Position;
  ghost?: boolean;
  thrusterFiring?: boolean;
  highlighted?: boolean;
  geometry?: THREE.BufferGeometry;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onContextMenu?: (e: ThreeEvent<MouseEvent>) => void;
}> = ({
  part,
  position,
  ghost = false,
  thrusterFiring = false,
  highlighted = false,
  geometry,
  onClick,
  onContextMenu,
}) => {
  const shape = geometry ?? getLitePartGeometry(part.kind);
  const rotation = useMemo(
    () => quarterTurnToRadians(part.rotation),
    [part.rotation]
  );
  const decalTexture = useMemo(
    () => (!ghost && part.decal ? getDecalTexture(part.decal) : null),
    [ghost, part.decal]
  );

  const usesWheelPalette = !ghost && part.kind === "wheel" && part.color === LITE_PART_SPECS.wheel.color;
  const isBoosterXl = part.kind === "booster_xl";
  const plumeColor =
    typeof part.props?.plumeColor === "string"
      ? part.props.plumeColor
      : isBoosterXl
        ? part.color || "#38BDF8"
        : "#FDBA74";

  return (
    <group position={position} rotation={rotation}>
      <mesh
        geometry={shape}
        castShadow={!ghost}
        receiveShadow={!ghost}
        raycast={ghost ? NO_RAYCAST : undefined}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        <meshStandardMaterial
          color={usesWheelPalette ? "#FFFFFF" : part.color}
          vertexColors={shape.hasAttribute("color") && !ghost}
          {...getWorkshopPartFinish(part.material)}
          transparent={ghost}
          opacity={ghost ? 0.45 : 1}
          depthWrite={!ghost}
          emissive={
            highlighted
              ? "#F59E0B"
              : part.kind === "cockpit"
                ? "#0284C7"
                : "#000000"
          }
          emissiveIntensity={
            highlighted ? 0.65 : part.kind === "cockpit" ? 0.12 : 0
          }
        />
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

/** Animated 3D wind streaks so players immediately see crosswind/headwind direction & strength */
const WindStreaks: React.FC<{ wind: Position; origin: Position }> = ({
  wind,
  origin,
}) => {
  const speed = Math.hypot(wind[0], wind[1], wind[2]);
  const groupRef = useRef<THREE.Group | null>(null);

  const dir = useMemo(() => {
    if (speed < 0.2) return new THREE.Vector3(1, 0, 0);
    return new THREE.Vector3(wind[0], wind[1], wind[2]).normalize();
  }, [wind, speed]);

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
      Array.from({ length: 14 }, (_, i) => ({
        offset: ((i * 2.7) % 18) - 9,
        y: 1.0 + (i % 5) * 2.1,
        cross: ((i * 3.7) % 14) - 7,
      })),
    []
  );

  useFrame(({ clock }) => {
    if (!groupRef.current || speed < 0.2) return;
    const t = clock.getElapsedTime();
    const children = groupRef.current.children;
    for (let i = 0; i < children.length; i++) {
      const mesh = children[i];
      const seed = seeds[i];
      if (!mesh || !seed) continue;
      const travel = (((seed.offset + t * speed * 0.85) % 18) + 18) % 18 - 9;
      mesh.position.set(
        origin[0] + dir.x * travel + dir.z * seed.cross,
        origin[1] + seed.y,
        origin[2] + dir.z * travel - dir.x * seed.cross
      );
    }
  });

  if (speed < 0.2) return null;

  return (
    <group ref={groupRef}>
      {seeds.map((_, idx) => (
        <mesh key={idx} quaternion={quat}>
          <cylinderGeometry args={[0.035, 0.035, 1.9, 6]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.42} />
        </mesh>
      ))}
    </group>
  );
};

/** Visual 3D environment for each trial (matches ProvingGroundSimulation colliders) */
const TrialArenaVisuals: React.FC<{
  trialId: ProvingTrialId;
  environment: TrialEnvironment;
  phase: "build" | "run";
  rivalPose?: { position: Position; quaternion: [number, number, number, number] } | null;
  boulderPose?: { position: Position; quaternion: [number, number, number, number] } | null;
  wreckingBall?: { pivot: Position; position: Position; radius: number } | null;
  windmills?: readonly WindmillPose[];
  clearedHoopIds?: readonly string[];
}> = ({
  trialId,
  environment,
  phase,
  rivalPose,
  boulderPose,
  wreckingBall,
  windmills,
  clearedHoopIds,
}) => {
  const trial = useMemo(() => getProvingTrial(trialId), [trialId]);
  const isIcy = environment.surfaceFriction <= 0.25;
  const deckColor = isIcy ? "#BAE6FD" : "#B7AFC8";
  const deckRoughness = isIcy ? 0.14 : 0.82;
  const wbPos: Position = wreckingBall?.position ?? [-5.8, 2.3, 0];
  const wbPivot: Position = wreckingBall?.pivot ?? [0, 9.5, 0];
  const clearedSet = useMemo(() => new Set(clearedHoopIds ?? []), [clearedHoopIds]);
  const displayWindmills: readonly WindmillPose[] =
    windmills && windmills.length > 0
      ? windmills
      : trialId === "windmill_gauntlet"
        ? [
            { position: [-2.2, 1.4, 4.5], angle: 0.35, length: 5.8 },
            { position: [2.2, 1.4, -5.5], angle: 1.45, length: 5.8 },
          ]
        : [];

  const chainTransform = useMemo(() => {
    const start = new THREE.Vector3(...wbPivot);
    const end = new THREE.Vector3(...wbPos);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const dir = end.clone().sub(start);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );
    return {
      mid: [mid.x, mid.y, mid.z] as Position,
      len,
      quat,
    };
  }, [wbPivot, wbPos]);

  return (
    <group>
      {/* Shared 3D Sky Hoops / Gates */}
      {trial.hoops?.map((hoop) => {
        const cleared = clearedSet.has(hoop.id);
        return (
          <group key={hoop.id} position={hoop.position}>
            <mesh>
              <torusGeometry args={[hoop.radius, 0.28, 12, 32]} />
              <meshStandardMaterial
                color={cleared ? "#22C55E" : "#F59E0B"}
                emissive={cleared ? "#16A34A" : "#D97706"}
                emissiveIntensity={0.45}
                roughness={0.25}
              />
            </mesh>
          </group>
        );
      })}

      {/* Shared Thermal Updraft Columns */}
      {environment.updrafts?.map((up, idx) => (
        <mesh key={idx} position={up.center}>
          <cylinderGeometry args={[up.radius, up.radius, up.height, 24, 1, true]} />
          <meshBasicMaterial
            color="#38BDF8"
            transparent
            opacity={0.14}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Shared Translucent Water Plane when waterLevel is active */}
      {typeof environment.waterLevel === "number" && (
        <mesh
          position={[0, environment.waterLevel, -5]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
        >
          <planeGeometry args={[80, 80]} />
          <meshStandardMaterial
            color="#0EA5E9"
            roughness={0.14}
            metalness={0.15}
            transparent
            opacity={0.72}
          />
        </mesh>
      )}

      {trialId === "battle_bots" && (
        <>
          {/* Raised 18x18 BattleBots Sumo Ring */}
          <mesh position={[0, -1, 0]} receiveShadow>
            <boxGeometry args={[18, 2, 18]} />
            <meshStandardMaterial color="#1E293B" roughness={0.62} />
          </mesh>
          {/* Glowing crimson hazard border */}
          <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[8.1, 8.9, 4]} />
            <meshBasicMaterial color="#EF4444" transparent opacity={0.75} />
          </mesh>
          {/* Center sumo circle */}
          <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.8, 3.05, 40]} />
            <meshBasicMaterial color="#F59E0B" transparent opacity={0.65} />
          </mesh>
          {/* 4 bouncy corner bollards */}
          {(
            [
              [-7.6, 0.7, -7.6],
              [7.6, 0.7, -7.6],
              [-7.6, 0.7, 7.6],
              [7.6, 0.7, 7.6],
            ] as Position[]
          ).map((c, idx) => (
            <mesh key={idx} position={c} castShadow receiveShadow>
              <boxGeometry args={[1.5, 1.4, 1.5]} />
              <meshStandardMaterial color="#EC4899" roughness={0.28} metalness={0.2} />
            </mesh>
          ))}
          {/* AI Rival BattleBot */}
          <group
            position={rivalPose?.position ?? [0, 0.85, -6.0]}
            quaternion={rivalPose?.quaternion ?? [0, 0, 0, 1]}
          >
            {/* Armored obsidian body */}
            <mesh position={[0, 0.8, 0]} castShadow receiveShadow>
              <boxGeometry args={[2.6, 1.25, 3.5]} />
              <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.6} />
            </mesh>
            {/* Glowing crimson visor */}
            <mesh position={[0, 1.45, 0.45]} castShadow>
              <boxGeometry args={[1.5, 0.45, 1.2]} />
              <meshStandardMaterial
                color="#EF4444"
                emissive="#DC2626"
                emissiveIntensity={0.7}
                roughness={0.2}
              />
            </mesh>
            {/* Front ramming wedge plow facing +Z */}
            <mesh position={[0, 0.48, 2.05]} rotation={[0.35, 0, 0]} castShadow>
              <boxGeometry args={[2.8, 0.65, 1.1]} />
              <meshStandardMaterial color="#F59E0B" roughness={0.28} metalness={0.65} />
            </mesh>
            {/* Rear thruster flame during run */}
            {phase === "run" && (
              <mesh position={[0, 0.85, -2.2]} rotation={[-Math.PI / 2, 0, 0]}>
                <coneGeometry args={[0.38, 1.3, 10]} />
                <meshBasicMaterial color="#FB923C" transparent opacity={0.85} />
              </mesh>
            )}
          </group>
        </>
      )}

      {trialId === "sky_hoops" && (
        <>
          {/* High cliff takeoff runway */}
          <mesh position={[0, 7.0, 10.5]} receiveShadow castShadow>
            <boxGeometry args={[9, 2, 13]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          {/* Takeoff lip */}
          <mesh position={[0, 7.4, 2.5]} rotation={[0.16, 0, 0]} receiveShadow castShadow>
            <boxGeometry args={[9, 1.4, 4.8]} />
            <meshStandardMaterial color="#F59E0B" roughness={0.45} />
          </mesh>
          {/* Distant green landing mesa */}
          <mesh position={[-2.0, 4.5, -45]} receiveShadow>
            <boxGeometry args={[15, 2, 15]} />
            <meshStandardMaterial color="#10B981" roughness={0.65} />
          </mesh>
        </>
      )}

      {trialId === "harbor_crossing" && (
        <>
          {/* Start wooden dock */}
          <mesh position={[0, 0.2, 12.5]} receiveShadow>
            <boxGeometry args={[10, 2, 9]} />
            <meshStandardMaterial color="#B45309" roughness={0.78} />
          </mesh>
          {/* Sloped boat launch apron */}
          <mesh position={[0, -0.45, 6.6]} rotation={[-0.26, 0, 0]} receiveShadow>
            <boxGeometry args={[10, 1.2, 5.2]} />
            <meshStandardMaterial color="#D97706" roughness={0.75} />
          </mesh>
          {/* Harbor rock pillars */}
          <mesh position={[-3.5, 0.5, -2.5]} castShadow receiveShadow>
            <boxGeometry args={[3.0, 5.0, 3.0]} />
            <meshStandardMaterial color="#64748B" roughness={0.85} />
          </mesh>
          <mesh position={[4.2, 0.5, -9.0]} castShadow receiveShadow>
            <boxGeometry args={[3.2, 5.0, 3.2]} />
            <meshStandardMaterial color="#64748B" roughness={0.85} />
          </mesh>
          {/* Sloped island beach ramp */}
          <mesh position={[0, -0.35, -15.0]} rotation={[0.25, 0, 0]} receiveShadow>
            <boxGeometry args={[13, 1.2, 6.8]} />
            <meshStandardMaterial color="#FCD34D" roughness={0.8} />
          </mesh>
          {/* Green target island */}
          <mesh position={[0, 0.45, -22.0]} receiveShadow>
            <boxGeometry args={[14, 2, 10]} />
            <meshStandardMaterial color="#10B981" roughness={0.68} />
          </mesh>
        </>
      )}

      {trialId === "windmill_gauntlet" && (
        <>
          <mesh position={[0, -1, 13.5]} receiveShadow>
            <boxGeometry args={[12.4, 2, 9]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          <mesh position={[0, -1, 0.0]} receiveShadow>
            <boxGeometry args={[12.4, 2, 19]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          <mesh position={[0, -1, -15.5]} receiveShadow>
            <boxGeometry args={[13, 2, 13]} />
            <meshStandardMaterial color="#10B981" roughness={0.65} />
          </mesh>
          {displayWindmills.map((wm, idx) => (
            <group key={idx} position={wm.position}>
              {/* Center hub post */}
              <mesh position={[0, -0.6, 0]} castShadow>
                <cylinderGeometry args={[0.45, 0.55, 2.4, 14]} />
                <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.5} />
              </mesh>
              {/* Rotating sweeper blade */}
              <mesh rotation={[0, wm.angle, 0]} castShadow receiveShadow>
                <boxGeometry args={[wm.length, 1.1, 0.9]} />
                <meshStandardMaterial color="#EF4444" roughness={0.35} metalness={0.2} />
              </mesh>
            </group>
          ))}
        </>
      )}

      {trialId === "orbital_pad" && (
        <>
          {/* Launch pad */}
          <mesh position={[0, -1, 8]} receiveShadow>
            <boxGeometry args={[9, 2, 9]} />
            <meshStandardMaterial color="#475569" roughness={0.55} />
          </mesh>
          {/* Elevated floating green landing pad */}
          <mesh position={[6, 8.0, -20]} receiveShadow castShadow>
            <boxGeometry args={[11, 2, 11]} />
            <meshStandardMaterial color="#10B981" roughness={0.5} />
          </mesh>
        </>
      )}

      {trialId === "canyon_jump" && (
        <>
          {/* Start runway */}
          <mesh position={[0, -1, 6.5]} receiveShadow>
            <boxGeometry args={[9, 2, 11]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          {/* Runway curbs */}
          <mesh position={[-4.6, 0.35, 6.5]} receiveShadow castShadow>
            <boxGeometry args={[0.5, 0.7, 11]} />
            <meshStandardMaterial color="#FFAA56" roughness={0.6} />
          </mesh>
          <mesh position={[4.6, 0.35, 6.5]} receiveShadow castShadow>
            <boxGeometry args={[0.5, 0.7, 11]} />
            <meshStandardMaterial color="#FFAA56" roughness={0.6} />
          </mesh>
          {/* 3D Launch Ramp */}
          <mesh position={[0, 0.15, -1.6]} rotation={[0.34, 0, 0]} receiveShadow>
            <boxGeometry args={[9, 1.7, 6.4]} />
            <meshStandardMaterial color="#D87A47" roughness={0.6} />
          </mesh>
          {/* Target Mesa */}
          <mesh position={[0, -1, -19]} receiveShadow>
            <boxGeometry args={[12, 2, 14]} />
            <meshStandardMaterial color="#388574" roughness={0.75} />
          </mesh>
          {/* Goal Beacon */}
          <mesh position={[0, 0.06, -16]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.2, 2.8, 32]} />
            <meshBasicMaterial color="#FFF4D2" transparent opacity={0.85} />
          </mesh>
        </>
      )}

      {trialId === "wrecking_ball" && (
        <>
          {/* Elevated Platform */}
          <mesh position={[0, -1, 0]} receiveShadow>
            <boxGeometry args={[7.5, 2, 7.5]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          {/* Hazard border trim */}
          <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[3.4, 3.72, 4]} />
            <meshBasicMaterial color="#EF4444" transparent opacity={0.55} />
          </mesh>
          {/* Overhead Crane Beam */}
          <mesh position={[0, 9.8, 0]} castShadow>
            <boxGeometry args={[12, 0.6, 0.8]} />
            <meshStandardMaterial color="#F59E0B" roughness={0.5} />
          </mesh>
          {/* Steel Chain */}
          <mesh position={chainTransform.mid} quaternion={chainTransform.quat}>
            <cylinderGeometry args={[0.1, 0.1, chainTransform.len, 8]} />
            <meshStandardMaterial color="#475569" metalness={0.8} roughness={0.3} />
          </mesh>
          {/* Giant Wrecking Ball */}
          <mesh position={wbPos} castShadow>
            <sphereGeometry args={[1.45, 24, 24]} />
            <meshStandardMaterial color="#334155" metalness={0.85} roughness={0.22} />
          </mesh>
        </>
      )}

      {trialId === "egg_drop" && (
        <>
          {/* Landing Pad */}
          <mesh position={[0, -1, 0]} receiveShadow>
            <boxGeometry args={[14, 2, 14]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          {/* Subtle ridges */}
          <mesh position={[-1.8, 0.15, 0]} receiveShadow>
            <boxGeometry args={[0.9, 0.3, 13]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.7} />
          </mesh>
          <mesh position={[1.8, 0.15, 0]} receiveShadow>
            <boxGeometry args={[0.9, 0.3, 13]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.7} />
          </mesh>
          {/* Drop zone bullseye */}
          <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.4, 1.9, 32]} />
            <meshBasicMaterial color="#38BDF8" transparent opacity={0.7} />
          </mesh>
          {/* Drop height guide pillar (visual cue in Build mode) */}
          {phase === "build" && (
            <mesh position={[0, 8, 0]}>
              <cylinderGeometry args={[0.04, 0.04, 16, 8]} />
              <meshBasicMaterial color="#38BDF8" transparent opacity={0.35} />
            </mesh>
          )}
        </>
      )}

      {trialId === "boulder_push" && (
        <>
          {/* Raised Arena */}
          <mesh position={[0, -1, 0.5]} receiveShadow>
            <boxGeometry args={[11, 2, 16]} />
            <meshStandardMaterial color={deckColor} roughness={deckRoughness} />
          </mesh>
          {/* Push direction chevrons */}
          <mesh position={[0, 0.03, -6.5]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[10.5, 1.4]} />
            <meshBasicMaterial color="#EF4444" transparent opacity={0.35} />
          </mesh>
          {/* Giant Boulder */}
          <mesh
            position={boulderPose?.position ?? [0, 1.55, -1.5]}
            quaternion={
              boulderPose
                ? new THREE.Quaternion(...boulderPose.quaternion)
                : undefined
            }
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[1.55, 1]} />
            <meshStandardMaterial color="#64748B" roughness={0.88} metalness={0.08} />
          </mesh>
        </>
      )}
    </group>
  );
};

/** Clean, calm studio turntable pad used during Build mode (decoupled from the simulation course) */
const LiteSceneContent: React.FC<LiteCanvasProps & { canTap: () => boolean }> = ({
  trialId,
  spaceflight,
  environment,
  phase,
  cameraView,
  parts,
  diagnostics,
  activePartKind,
  removeMode,
  mirrorX,
  runNonce,
  previousRoute,
  completedRoute,
  highlightedPartIds,
  pilotControlsRef,
  onSnapSocket,
  onRemovePart,
  onSimSnapshot,
  canTap,
}) => {
  const { camera } = useThree();
  const trial = useMemo(() => getProvingTrial(trialId), [trialId]);

  const [hoveredSocketId, setHoveredSocketId] = useState<string | null>(null);
  const [simSnap, setSimSnap] = useState<ProvingSimSnapshot | null>(null);
  const frameSnapshot = useRef<ProvingSimSnapshot | null>(null);
  const simRef = useRef<ProvingGroundSimulation | null>(null);
  const debrisGroups = useRef(new Map<string, THREE.Group>());
  const contraptionGroupRef = useRef<THREE.Group | null>(null);

  // Compute stage spawn origin (where you build in-place on the launchpad!)
  const buildBasePos = useMemo<Position>(() => {
    return spaceflight ? [0, 0, 0] : trial.spawnPosition;
  }, [spaceflight, trial.spawnPosition]);

  // Normalized minY so contraption sits cleanly on the pad in Build Mode
  const minY = useMemo(() => {
    let m = Infinity;
    for (const p of Object.values(parts)) {
      if (p.position[1] < m) m = p.position[1];
    }
    return Number.isFinite(m) ? m : 0;
  }, [parts]);

  // Open 3D magnetic sockets in Build Mode
  const sockets = useMemo(
    () =>
      phase === "build" && !removeMode
        ? getLiteSockets(parts, activePartKind, mirrorX)
        : [],
    [phase, removeMode, parts, activePartKind, mirrorX]
  );

  const hoveredSocket = useMemo(
    () => sockets.find((s) => s.id === hoveredSocketId) ?? null,
    [sockets, hoveredSocketId]
  );

  // Wheel wells hang one cell below a ground-level body. Drop the build floor
  // while placing wheels so those connectors sit on the pad and the body is
  // shown raised above them.
  const buildFloor = useMemo(() => {
    if (phase !== "build" || removeMode || activePartKind !== "wheel") return minY;
    return sockets.reduce((floor, socket) => Math.min(floor, socket.position[1]), minY);
  }, [phase, removeMode, activePartKind, sockets, minY]);

  const orbitTarget = useMemo<Position>(() => {
    if (cameraView === "scout" && trial.scoutTargetPos) {
      return trial.scoutTargetPos;
    }
    return [buildBasePos[0], buildBasePos[1] + 1.2, buildBasePos[2]];
  }, [cameraView, trial.scoutTargetPos, buildBasePos]);

  // Position camera smoothly between Focus Pad and Scout Course in Build Mode
  useEffect(() => {
    if (phase !== "build") return;
    if (cameraView === "scout" && trial.scoutCameraPos) {
      camera.position.set(...trial.scoutCameraPos);
      const t = trial.scoutTargetPos ?? [0, 2, -6];
      camera.lookAt(t[0], t[1], t[2]);
    } else {
      camera.position.set(
        buildBasePos[0] + 7.4,
        buildBasePos[1] + 5.2,
        buildBasePos[2] + 7.4
      );
      camera.lookAt(buildBasePos[0], buildBasePos[1] + 1.2, buildBasePos[2]);
    }
  }, [phase, cameraView, trial.scoutCameraPos, trial.scoutTargetPos, buildBasePos, camera]);

  // Boot or dispose Rapier simulation when entering/leaving Run Mode
  useEffect(() => {
    if (phase !== "run") {
      simRef.current?.dispose();
      simRef.current = null;
      setSimSnap(null);
      return;
    }

    frameSnapshot.current = null;
    setSimSnap(null);
    let cancelled = false;
    void ProvingGroundSimulation.create(trialId, parts, environment).then((sim) => {
      if (cancelled) {
        sim.dispose();
        return;
      }
      simRef.current = sim;
      const initial = sim.getSnapshot();
      setSimSnap(initial);
      onSimSnapshot(initial);
    });

    return () => {
      cancelled = true;
      simRef.current?.dispose();
      simRef.current = null;
    };
    // Intentionally keyed on phase + trialId + runNonce
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, trialId, runNonce]);

  const lastUiReportRef = useRef(0);

  useFrame((_, delta) => {
    if (phase !== "run" || !simRef.current) return;

    const prior = frameSnapshot.current;
    const snap = simRef.current.step(delta, pilotControlsRef.current);
    frameSnapshot.current = snap;

    for (const debris of snap.debris) {
      const group = debrisGroups.current.get(debris.id);
      group?.position.set(...debris.position);
      group?.quaternion.set(...debris.quaternion);
    }

    if (contraptionGroupRef.current) {
      contraptionGroupRef.current.position.set(...snap.contraption.position);
      contraptionGroupRef.current.quaternion.set(...snap.contraption.quaternion);
    }

    // Dynamic 3D chase camera during the physics run
    const [px, py, pz] = snap.contraption.position;
    const targetCamPos =
      trialId === "sky_hoops" || trialId === "orbital_pad"
        ? new THREE.Vector3(px + 2.5, Math.max(4.5, py + 4.8), pz + 13.5)
        : trialId === "harbor_crossing" || trialId === "windmill_gauntlet"
          ? new THREE.Vector3(px + 5.5, Math.max(4.8, py + 5.8), pz + 12.5)
          : trialId === "canyon_jump"
            ? new THREE.Vector3(px + 9.5, Math.max(3.5, py + 5.2), pz + 9.5)
            : trialId === "egg_drop"
              ? new THREE.Vector3(px + 10.5, Math.max(3.8, py + 3.2), pz + 10.5)
              : new THREE.Vector3(px + 9.5, Math.max(4.5, py + 5.5), pz + 9.5);

    camera.position.lerp(targetCamPos, Math.min(1, delta * 4.5));
    camera.lookAt(px, Math.max(0.5, py + 0.8), pz);

    // Throttle React state updates to ~20Hz while keeping 60fps 3D transforms
    const now = performance.now();
    if (now - lastUiReportRef.current > 45 ||
        prior?.status !== snap.status || prior?.debris.length !== snap.debris.length) {
      lastUiReportRef.current = now;
      setSimSnap(snap);
      onSimSnapshot(snap);
    }
  });

  const activeSpec = LITE_PART_SPECS[activePartKind];
  const highlightedSet = useMemo(
    () => new Set(highlightedPartIds ?? []),
    [highlightedPartIds]
  );
  const detachedKey = JSON.stringify(simSnap?.debris.map(({ id }) => id) ?? []);
  const detachedIds = useMemo(() => new Set<string>(JSON.parse(detachedKey)), [detachedKey]);
  const connectedGeometries = useMemo(() => {
    const attachedParts = detachedIds.size === 0
      ? parts
      : Object.fromEntries(Object.entries(parts).filter(([id]) => !detachedIds.has(id)));
    return getConnectedGeometries(attachedParts, getLitePartGeometry);
  }, [parts, detachedIds]);

  // Center of mass in build-pad space
  const comLocal: Position = [
    diagnostics.centerOfMass[0],
    diagnostics.centerOfMass[1] - buildFloor + 0.5,
    diagnostics.centerOfMass[2],
  ];

  const skyColor = spaceflight ? "#060913" : trialId === "canyon_jump" ? "#FBE2C7" : "#EEE6F2";

  return (
    <>
      <color attach="background" args={[skyColor]} />
      <fog attach="fog" args={[skyColor, 48, 125]} />

      <ambientLight intensity={0.56} />
      <hemisphereLight args={["#FFF6E7", "#8E83A4", 0.42]} />
      <directionalLight
        position={[18, 30, 18]}
        intensity={1.2}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={2}
        shadow-camera-far={95}
        shadow-camera-left={-35}
        shadow-camera-right={35}
        shadow-camera-top={35}
        shadow-camera-bottom={-35}
      />

      {phase === "build" && (
        <OrbitControls
          makeDefault
          target={orbitTarget}
          enablePan
          enableDamping
          dampingFactor={0.08}
          minDistance={5}
          maxDistance={65}
          maxPolarAngle={Math.PI / 2.04}
        />
      )}

      {spaceflight ? (
        <>
          <Starfield />
          <gridHelper args={[16, 16, "#4c79a3", "#243a56"]} raycast={NO_RAYCAST} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} raycast={NO_RAYCAST}>
            <ringGeometry args={[7.75, 7.95, 64]} />
            <meshBasicMaterial color="#426b91" />
          </mesh>
        </>
      ) : (
        <>
          <TrialArenaVisuals
            trialId={trialId}
            environment={environment}
            phase={phase}
            rivalPose={simSnap?.rival}
            boulderPose={simSnap?.boulder}
            wreckingBall={simSnap?.wreckingBall}
            windmills={simSnap?.windmills}
            clearedHoopIds={simSnap?.clearedHoopIds}
          />
          {previousRoute && previousRoute.length > 1 &&
            (phase === "run" || cameraView === "scout") && (
              <Line points={previousRoute} color="#6D28D9" lineWidth={3}
                dashed dashSize={0.42} gapSize={0.27} raycast={NO_RAYCAST} />
            )}
          {completedRoute && completedRoute.length > 1 && (
            <Line points={completedRoute} color="#0369A1" lineWidth={3} raycast={NO_RAYCAST} />
          )}
          <WindStreaks
            wind={environment.wind}
            origin={simSnap ? simSnap.contraption.position : buildBasePos}
          />
        </>
      )}

      {/* Build Mode: Contraption in-place on the Stage Launchpad + 3D Magnetic Sockets + CoM Plumb-Bob */}
      {phase === "build" && (
        <group position={buildBasePos}>
          {Object.entries(parts).map(([id, part]) => {
            const localPos: Position = [
              part.position[0],
              part.position[1] - buildFloor + 0.5,
              part.position[2],
            ];
            return (
              <PartMesh
                key={id}
                part={part}
                position={localPos}
                highlighted={highlightedSet.has(id)}
                geometry={connectedGeometries.get(id)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (removeMode && canTap()) {
                    onRemovePart(id);
                  }
                }}
                onContextMenu={(e) => {
                  e.stopPropagation();
                  onRemovePart(id);
                }}
              />
            );
          })}

          {/* Live 3D Center-of-Mass Plumb-Bob */}
          <group>
            <mesh position={comLocal}>
              <sphereGeometry args={[0.18, 12, 12]} />
              <meshBasicMaterial
                color={diagnostics.stability < 0.55 ? "#EF4444" : "#10B981"}
                depthTest={false}
              />
            </mesh>
            <mesh position={[comLocal[0], comLocal[1] / 2, comLocal[2]]}>
              <cylinderGeometry args={[0.025, 0.025, Math.max(0.1, comLocal[1]), 6]} />
              <meshBasicMaterial
                color={diagnostics.stability < 0.55 ? "#EF4444" : "#10B981"}
                transparent
                opacity={0.55}
              />
            </mesh>
          </group>

          {/* 3D Magnetic Socket Dots */}
          {sockets.map((socket) => {
            const isHovered = socket.id === hoveredSocketId;
            const localPos: Position = [
              socket.position[0],
              socket.position[1] - buildFloor + 0.5,
              socket.position[2],
            ];
            return (
              <group key={socket.id} position={localPos}>
                <mesh
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setHoveredSocketId(socket.id);
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 0 && canTap()) setHoveredSocketId(socket.id);
                  }}
                  onPointerOut={() => {
                    setHoveredSocketId((prev) => prev === socket.id ? null : prev);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (canTap()) onSnapSocket(socket);
                  }}
                >
                  <sphereGeometry args={[0.36, 12, 8]} />
                  <meshBasicMaterial visible={false} />
                </mesh>
                <mesh raycast={NO_RAYCAST}>
                  <sphereGeometry args={[isHovered ? 0.22 : 0.15, 12, 8]} />
                  <meshBasicMaterial
                    color={isHovered ? "#0369A1" : "#0EA5E9"}
                    transparent opacity={isHovered ? 1 : 0.8}
                  />
                </mesh>
              </group>
            );
          })}

          {/* Translucent Hover Ghost (+ Mirror Ghost) */}
          {hoveredSocket && (
            <>
              <mesh
                raycast={NO_RAYCAST}
                position={[
                  hoveredSocket.position[0] - hoveredSocket.normal[0] * 0.49,
                  hoveredSocket.position[1] - buildFloor + 0.5 - hoveredSocket.normal[1] * 0.49,
                  hoveredSocket.position[2] - hoveredSocket.normal[2] * 0.49,
                ]}
                quaternion={new THREE.Quaternion().setFromUnitVectors(
                  new THREE.Vector3(0, 0, 1),
                  new THREE.Vector3(...hoveredSocket.normal)
                )}
              >
                <ringGeometry args={[0.29, 0.36, 24]} />
                <meshBasicMaterial color="#0284C7" side={THREE.DoubleSide} />
              </mesh>
              <PartMesh
                ghost
                part={{
                  kind: activePartKind,
                  position: hoveredSocket.position,
                  rotation: hoveredSocket.autoRotation,
                  color: activeSpec.color,
                  material: activeSpec.material,
                  layer: "default",
                }}
                position={[
                  hoveredSocket.position[0],
                  hoveredSocket.position[1] - buildFloor + 0.5,
                  hoveredSocket.position[2],
                ]}
              />
              {hoveredSocket.mirrorPosition && hoveredSocket.mirrorRotation && (
                <PartMesh
                  ghost
                  part={{
                    kind: activePartKind,
                    position: hoveredSocket.mirrorPosition,
                    rotation: hoveredSocket.mirrorRotation,
                    color: activeSpec.color,
                    material: activeSpec.material,
                    layer: "default",
                  }}
                  position={[
                    hoveredSocket.mirrorPosition[0],
                    hoveredSocket.mirrorPosition[1] - buildFloor + 0.5,
                    hoveredSocket.mirrorPosition[2],
                  ]}
                />
              )}
            </>
          )}
        </group>
      )}

      {phase === "run" && (
        <TrialParticles
          key={runNonce}
          snapshot={frameSnapshot}
          parts={parts}
          minY={minY}
          environment={environment}
        />
      )}

      {phase === "run" && simSnap?.debris.map(({ id, position, quaternion }) => {
        const part = parts[id];
        if (!part) return null;
        return (
          <group
            key={id}
            position={position}
            quaternion={quaternion}
            ref={(group) => {
              if (group) debrisGroups.current.set(id, group);
              else debrisGroups.current.delete(id);
            }}
          >
            <PartMesh part={{ ...part, rotation: [0, 0, 0] }} position={[0, 0, 0]} />
          </group>
        );
      })}

      {/* Run Mode: Live Rapier Compound Rigid Body */}
      {phase === "run" && (
        <group
          ref={contraptionGroupRef}
          position={simSnap?.contraption.position ?? buildBasePos}
        >
          {Object.entries(parts).filter(([id]) => !detachedIds.has(id)).map(([id, part]) => (
            <PartMesh
              key={id}
              part={part}
              position={[
                part.position[0],
                part.position[1] - minY + 0.5,
                part.position[2],
              ]}
              highlighted={highlightedSet.has(id)}
              geometry={connectedGeometries.get(id)}
              thrusterFiring={simSnap?.firingThrusterIds.includes(id)}
            />
          ))}
        </group>
      )}
    </>
  );
};

export const LiteCanvas: React.FC<LiteCanvasProps> = (props) => {
  const pointers = useRef(new Set<number>());
  const tap = useRef<{ x: number; y: number; valid: boolean } | null>(null);
  const cancelIfMoved = (event: React.PointerEvent) => {
    const start = tap.current;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP_PX) {
      start.valid = false;
    }
  };

  return (
    <div
      className="h-full w-full touch-none select-none"
      onPointerDownCapture={(event) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size === 0) {
          tap.current = { x: event.clientX, y: event.clientY, valid: event.button === 0 };
        } else if (tap.current) {
          tap.current.valid = false;
        }
        pointers.current.add(event.pointerId);
      }}
      onPointerMoveCapture={(event) => {
        if (pointers.current.has(event.pointerId)) cancelIfMoved(event);
      }}
      onPointerUpCapture={(event) => {
        pointers.current.delete(event.pointerId);
        cancelIfMoved(event);
      }}
      onPointerCancelCapture={(event) => {
        pointers.current.delete(event.pointerId);
        if (tap.current) tap.current.valid = false;
      }}
      onLostPointerCapture={(event) => {
        if (pointers.current.delete(event.pointerId) && tap.current) tap.current.valid = false;
      }}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 46, near: 0.1, far: 160 }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <LiteSceneContent {...props} canTap={() => tap.current?.valid === true} />
      </Canvas>
    </div>
  );
};
