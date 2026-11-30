import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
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
import {
  getPartGeometry,
  quarterTurnToRadians,
} from "@/components/editor/parts/geometries";
import {
  ProvingGroundSimulation,
  type ProvingSimSnapshot,
} from "@/simulation/provingGroundSim";

export interface LiteCanvasProps {
  trialId: ProvingTrialId;
  environment: TrialEnvironment;
  phase: "build" | "run";
  previewConditions: boolean;
  parts: Record<string, Part>;
  diagnostics: ContraptionDiagnostics;
  activePartKind: LitePartKind;
  removeMode: boolean;
  mirrorX: boolean;
  runNonce: number;
  boostHeldRef: React.MutableRefObject<boolean>;
  onSnapSocket: (socket: LiteSocket) => void;
  onRemovePart: (partId: string) => void;
  onSimSnapshot: (snap: ProvingSimSnapshot) => void;
}

const PartMesh: React.FC<{
  part: Part;
  position: Position;
  ghost?: boolean;
  thrusterFiring?: boolean;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onContextMenu?: (e: ThreeEvent<MouseEvent>) => void;
}> = ({
  part,
  position,
  ghost = false,
  thrusterFiring = false,
  onClick,
  onContextMenu,
}) => {
  const geometry = useMemo(() => getPartGeometry(part.kind), [part.kind]);
  const rotation = useMemo(
    () => quarterTurnToRadians(part.rotation),
    [part.rotation]
  );

  const isMetallic = part.material === "metallic";
  const isGlossy = part.material === "glossy";

  return (
    <group position={position} rotation={rotation}>
      <mesh
        geometry={geometry}
        castShadow={!ghost}
        receiveShadow={!ghost}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        <meshStandardMaterial
          color={part.color}
          roughness={isMetallic ? 0.28 : isGlossy ? 0.22 : 0.72}
          metalness={isMetallic ? 0.65 : isGlossy ? 0.12 : 0.04}
          transparent={ghost}
          opacity={ghost ? 0.45 : 1}
          emissive={part.kind === "cockpit" ? "#0284C7" : "#000000"}
          emissiveIntensity={part.kind === "cockpit" ? 0.28 : 0}
        />
      </mesh>
      {part.kind === "thruster" && thrusterFiring && !ghost && (
        <mesh position={[0, 0, 0.95]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.32, 1.15, 10]} />
          <meshBasicMaterial color="#FDBA74" transparent opacity={0.9} />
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
  boulderPose?: { position: Position; quaternion: [number, number, number, number] } | null;
  wreckingBall?: { pivot: Position; position: Position; radius: number } | null;
}> = ({ trialId, environment, phase, boulderPose, wreckingBall }) => {
  const isIcy = environment.surfaceFriction <= 0.25;
  const deckColor = isIcy ? "#BAE6FD" : "#CBD5E1";
  const deckRoughness = isIcy ? 0.14 : 0.82;
  const wbPos: Position = wreckingBall?.position ?? [-5.8, 2.3, 0];
  const wbPivot: Position = wreckingBall?.pivot ?? [0, 9.5, 0];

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
            <meshStandardMaterial color="#F59E0B" roughness={0.6} />
          </mesh>
          <mesh position={[4.6, 0.35, 6.5]} receiveShadow castShadow>
            <boxGeometry args={[0.5, 0.7, 11]} />
            <meshStandardMaterial color="#F59E0B" roughness={0.6} />
          </mesh>
          {/* 3D Launch Ramp */}
          <mesh position={[0, 0.15, -1.6]} rotation={[0.34, 0, 0]} receiveShadow>
            <boxGeometry args={[9, 1.7, 6.4]} />
            <meshStandardMaterial color="#FB923C" roughness={0.6} />
          </mesh>
          {/* Target Mesa */}
          <mesh position={[0, -1, -19]} receiveShadow>
            <boxGeometry args={[12, 2, 14]} />
            <meshStandardMaterial color="#10B981" roughness={0.75} />
          </mesh>
          {/* Goal Beacon */}
          <mesh position={[0, 0.06, -16]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.2, 2.8, 32]} />
            <meshBasicMaterial color="#ECFDF5" transparent opacity={0.85} />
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
const WorkbenchTurntable: React.FC<{
  environment: TrialEnvironment;
  previewConditions: boolean;
}> = ({ environment, previewConditions }) => {
  const isIcy = previewConditions && environment.surfaceFriction <= 0.25;
  const isLowGrav = previewConditions && environment.gravity > -6;
  const padColor = isIcy ? "#E0F2FE" : isLowGrav ? "#EDE9FE" : "#F8FAFC";
  const ringColor = isIcy ? "#38BDF8" : isLowGrav ? "#818CF8" : "#CBD5E1";

  return (
    <group>
      {/* Infinite soft studio floor */}
      <mesh
        position={[0, -0.09, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
      >
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial color="#E9EEF4" roughness={0.95} />
      </mesh>

      {/* Circular workbench turntable pad */}
      <mesh position={[0, -0.04, 0]} receiveShadow>
        <cylinderGeometry args={[5.2, 5.4, 0.08, 48]} />
        <meshStandardMaterial
          color={padColor}
          roughness={isIcy ? 0.16 : 0.72}
          metalness={isIcy ? 0.12 : 0.04}
        />
      </mesh>

      {/* Subtle outer rim ring */}
      <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[5.12, 5.24, 48]} />
        <meshBasicMaterial color={ringColor} transparent opacity={0.75} />
      </mesh>

      {/* Subtle 1× studio reference grid */}
      <gridHelper args={[8, 8, "#CBD5E1", "#E2E8F0"]} position={[0, 0.01, 0]} />
    </group>
  );
};

const WORKBENCH_ORIGIN: Position = [0, 0, 0];

const LiteSceneContent: React.FC<LiteCanvasProps> = ({
  trialId,
  environment,
  phase,
  previewConditions,
  parts,
  diagnostics,
  activePartKind,
  removeMode,
  mirrorX,
  runNonce,
  boostHeldRef,
  onSnapSocket,
  onRemovePart,
  onSimSnapshot,
}) => {
  const { camera } = useThree();
  const trial = useMemo(() => getProvingTrial(trialId), [trialId]);

  const [hoveredSocketId, setHoveredSocketId] = useState<string | null>(null);
  const [simSnap, setSimSnap] = useState<ProvingSimSnapshot | null>(null);
  const simRef = useRef<ProvingGroundSimulation | null>(null);
  const contraptionGroupRef = useRef<THREE.Group | null>(null);

  // Compute stage spawn origin (where the contraption starts in Run Mode)
  const buildBasePos = useMemo<Position>(() => {
    const [sx, sy, sz] = trial.spawnPosition;
    return [sx, sy, sz];
  }, [trial.spawnPosition]);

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

  // Position camera smoothly on the clean Workbench when returning to Build Mode
  useEffect(() => {
    if (phase !== "build") return;
    camera.position.set(7.4, 5.2, 7.4);
    camera.lookAt(0, 1.2, 0);
  }, [phase, camera]);

  // Boot or dispose Rapier simulation when entering/leaving Run Mode
  useEffect(() => {
    if (phase !== "run") {
      simRef.current?.dispose();
      simRef.current = null;
      setSimSnap(null);
      return;
    }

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

    const snap = simRef.current.step(delta, boostHeldRef.current);

    if (contraptionGroupRef.current) {
      contraptionGroupRef.current.position.set(...snap.contraption.position);
      contraptionGroupRef.current.quaternion.set(...snap.contraption.quaternion);
    }

    // Dynamic 3D chase camera during the physics run
    const [px, py, pz] = snap.contraption.position;
    const targetCamPos =
      trialId === "canyon_jump"
        ? new THREE.Vector3(px + 9.5, Math.max(3.5, py + 5.2), pz + 9.5)
        : trialId === "egg_drop"
        ? new THREE.Vector3(px + 10.5, Math.max(3.8, py + 3.2), pz + 10.5)
        : new THREE.Vector3(px + 9.5, Math.max(4.5, py + 5.5), pz + 9.5);

    camera.position.lerp(targetCamPos, Math.min(1, delta * 4.5));
    camera.lookAt(px, Math.max(0.5, py + 0.8), pz);

    // Throttle React state updates to ~20Hz while keeping 60fps 3D transforms
    const now = performance.now();
    if (now - lastUiReportRef.current > 45 || snap.status !== "running") {
      lastUiReportRef.current = now;
      setSimSnap(snap);
      onSimSnapshot(snap);
    }
  });

  const activeSpec = LITE_PART_SPECS[activePartKind];

  // Center of mass in build-pad space
  const comLocal: Position = [
    diagnostics.centerOfMass[0],
    diagnostics.centerOfMass[1] - minY + 0.5,
    diagnostics.centerOfMass[2],
  ];

  return (
    <>
      <color attach="background" args={["#EEF2F6"]} />
      <fog attach="fog" args={["#EEF2F6", 28, 72]} />

      <ambientLight intensity={0.75} />
      <hemisphereLight args={["#FFFFFF", "#94A3B8", 0.55]} />
      <directionalLight
        position={[14, 24, 14]}
        intensity={1.2}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={2}
        shadow-camera-far={65}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
      />

      {phase === "build" && (
        <OrbitControls
          makeDefault
          target={[0, 1.2, 0]}
          enablePan={false}
          enableDamping
          dampingFactor={0.08}
          minDistance={5}
          maxDistance={20}
          maxPolarAngle={Math.PI / 2.04}
        />
      )}

      {/* Build Mode: Clean Workbench Turntable (+ optional subtle condition preview) */}
      {phase === "build" ? (
        <>
          <WorkbenchTurntable
            environment={environment}
            previewConditions={previewConditions}
          />
          {previewConditions && (
            <WindStreaks wind={environment.wind} origin={WORKBENCH_ORIGIN} />
          )}
        </>
      ) : (
        /* Run Mode: Dedicated Proving Ground Stage + Live 3D Wind Streaks */
        <>
          <TrialArenaVisuals
            trialId={trialId}
            environment={environment}
            phase={phase}
            boulderPose={simSnap?.boulder}
            wreckingBall={simSnap?.wreckingBall}
          />
          <WindStreaks
            wind={environment.wind}
            origin={simSnap ? simSnap.contraption.position : buildBasePos}
          />
        </>
      )}

      {/* Build Mode: Contraption on Workbench + 3D Magnetic Sockets + Live Center-of-Mass Plumb-Bob */}
      {phase === "build" && (
        <group position={WORKBENCH_ORIGIN}>
          {Object.entries(parts).map(([id, part]) => {
            const localPos: Position = [
              part.position[0],
              part.position[1] - minY + 0.5,
              part.position[2],
            ];
            return (
              <PartMesh
                key={id}
                part={part}
                position={localPos}
                onClick={(e) => {
                  e.stopPropagation();
                  if (removeMode) {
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
              socket.position[1] - minY + 0.5,
              socket.position[2],
            ];
            return (
              <mesh
                key={socket.id}
                position={localPos}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredSocketId(socket.id);
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  setHoveredSocketId((prev) =>
                    prev === socket.id ? null : prev
                  );
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSnapSocket(socket);
                }}
              >
                <sphereGeometry args={[isHovered ? 0.24 : 0.16, 12, 12]} />
                <meshBasicMaterial
                  color={isHovered ? "#0EA5E9" : "#38BDF8"}
                  transparent
                  opacity={isHovered ? 0.95 : 0.55}
                />
              </mesh>
            );
          })}

          {/* Translucent Hover Ghost (+ Mirror Ghost) */}
          {hoveredSocket && (
            <>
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
                  hoveredSocket.position[1] - minY + 0.5,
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
                    hoveredSocket.mirrorPosition[1] - minY + 0.5,
                    hoveredSocket.mirrorPosition[2],
                  ]}
                />
              )}
            </>
          )}
        </group>
      )}

      {/* Run Mode: Live Rapier Compound Rigid Body */}
      {phase === "run" && (
        <group
          ref={contraptionGroupRef}
          position={simSnap?.contraption.position ?? buildBasePos}
        >
          {Object.entries(parts).map(([id, part]) => (
            <PartMesh
              key={id}
              part={part}
              position={[
                part.position[0],
                part.position[1] - minY + 0.5,
                part.position[2],
              ]}
              thrusterFiring={Boolean(simSnap?.thrustersFiring)}
            />
          ))}
        </group>
      )}
    </>
  );
};

export const LiteCanvas: React.FC<LiteCanvasProps> = (props) => {
  return (
    <div className="h-full w-full touch-none select-none">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 46, near: 0.1, far: 160 }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <LiteSceneContent {...props} />
      </Canvas>
    </div>
  );
};
