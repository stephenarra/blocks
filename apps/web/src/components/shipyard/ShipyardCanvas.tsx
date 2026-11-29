import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  evaluateSocketPlacement,
  getOpenSockets,
  getPartDefinition,
  rotateVectorByQuarterTurn,
  type OpenSocket,
  type Part,
  type Position,
  type QuarterTurn,
  type ShipDiagnostics,
  type ShipPartKind,
  type SocketPlacementResult,
} from "@blocks/core";
import {
  getPartGeometry,
  quarterTurnToRadians,
} from "@/components/editor/parts/geometries";
import {
  ShipFlightEngine,
  type FlightInput,
  type FlightStatus,
} from "@/simulation/shipFlight";
import {
  playExplosionSound,
  playLaserSound,
  playWarningSound,
} from "@/lib/sound";

export interface FlightHudSnapshot {
  status: FlightStatus;
  distance: number;
  score: number;
  asteroidsDestroyed: number;
  coreHp: number;
  maxCoreHp: number;
  partsAlive: number;
  partsLost: number;
  speed: number;
  thrustImbalance: number;
  hasBlasters: boolean;
}

export interface ShipyardCanvasProps {
  phase: "build" | "flight";
  parts: Record<string, Part>;
  diagnostics: ShipDiagnostics;
  activePartKind: ShipPartKind;
  removeMode: boolean;
  mirrorX: boolean;
  manualRotation: QuarterTurn | null;
  flightRunId: number;
  touchInputRef: React.MutableRefObject<FlightInput>;
  onPlaceAtSocket: (placement: SocketPlacementResult) => void;
  onRemovePart: (partId: string) => void;
  onHoverPlacementChange: (placement: SocketPlacementResult | null) => void;
  onFlightHudUpdate: (snapshot: FlightHudSnapshot) => void;
}

// ── Shared Background Starfield ───────────────────────────────────────────────

const Starfield: React.FC<{ anchorZ?: number }> = ({ anchorZ = 0 }) => {
  const pointsRef = useRef<THREE.Points>(null);

  const positions = useMemo(() => {
    const count = 420;
    const arr = new Float32Array(count * 3);
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (next() - 0.5) * 140;
      arr[i * 3 + 1] = -18 + (next() - 0.5) * 32;
      arr[i * 3 + 2] = (next() - 0.5) * 180;
    }
    return arr;
  }, []);

  useFrame(() => {
    if (!pointsRef.current) return;
    // Wrap starfield smoothly around the ship in flight
    const snapZ = Math.round(anchorZ / 60) * 60;
    pointsRef.current.position.z = snapZ;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        color="#93C5FD"
        size={0.28}
        sizeAttenuation
        transparent
        opacity={0.75}
      />
    </points>
  );
};

// ── Material Helper for Crisp Toy Sci-Fi Look ─────────────────────────────────

const ShipPartMesh: React.FC<{
  part: Part;
  opacity?: number;
  transparent?: boolean;
  emissiveOverride?: string;
  emissiveIntensity?: number;
  scale?: number;
}> = ({
  part,
  opacity = 1,
  transparent = false,
  emissiveOverride,
  emissiveIntensity,
  scale = 1,
}) => {
  const geometry = useMemo(() => getPartGeometry(part.kind), [part.kind]);
  const rotation = useMemo(
    () => quarterTurnToRadians(part.rotation),
    [part.rotation]
  );

  const isMetallic = part.material === "metallic";
  const isGlossy = part.material === "glossy";
  const isEmissive = part.material === "emissive";

  return (
    <mesh
      geometry={geometry}
      rotation={rotation}
      scale={scale}
      castShadow={!transparent}
      receiveShadow={!transparent}
    >
      <meshStandardMaterial
        color={part.color}
        roughness={isGlossy ? 0.2 : isMetallic ? 0.28 : 0.52}
        metalness={isMetallic ? 0.72 : isGlossy ? 0.15 : 0.12}
        emissive={emissiveOverride ?? (isEmissive ? part.color : "#000000")}
        emissiveIntensity={
          emissiveIntensity ?? (isEmissive ? 0.45 : 0)
        }
        transparent={transparent}
        opacity={opacity}
      />
    </mesh>
  );
};

// ── Launchpad Floor with Forward Chevron ──────────────────────────────────────

const LaunchpadDeck: React.FC = () => {
  return (
    <group position={[0, -0.52, 0]}>
      {/* Outer docking ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[5.4, 5.75, 48]} />
        <meshBasicMaterial color="#38BDF8" transparent opacity={0.35} />
      </mesh>
      {/* Subtle dark pad surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <circleGeometry args={[5.4, 48]} />
        <meshStandardMaterial
          color="#0F172A"
          roughness={0.85}
          metalness={0.2}
          transparent
          opacity={0.75}
        />
      </mesh>
      {/* Subtle deck grid */}
      <gridHelper args={[10, 10, "#1E3A5F", "#16243D"]} position={[0, 0.01, 0]} />
      {/* Forward (-Z) glowing chevron */}
      <group position={[0, 0.03, -6.3]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.7, 1.2, 3]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.85} />
        </mesh>
      </group>
      {/* Center X=0 mirror axis line */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.04, 11]} />
        <meshBasicMaterial color="#38BDF8" transparent opacity={0.22} />
      </mesh>
    </group>
  );
};

// ── Build Phase Scene ─────────────────────────────────────────────────────────

const ShipyardBuildScene: React.FC<{
  parts: Record<string, Part>;
  diagnostics: ShipDiagnostics;
  activePartKind: ShipPartKind;
  removeMode: boolean;
  mirrorX: boolean;
  manualRotation: QuarterTurn | null;
  onPlaceAtSocket: (placement: SocketPlacementResult) => void;
  onRemovePart: (partId: string) => void;
  onHoverPlacementChange: (placement: SocketPlacementResult | null) => void;
}> = ({
  parts,
  diagnostics,
  activePartKind,
  removeMode,
  mirrorX,
  manualRotation,
  onPlaceAtSocket,
  onRemovePart,
  onHoverPlacementChange,
}) => {
  const { camera } = useThree();
  const [hoveredSocket, setHoveredSocket] = useState<OpenSocket | null>(null);
  const [hoveredRemoveId, setHoveredRemoveId] = useState<string | null>(null);

  // Reset camera smoothly into an inviting 3/4 overhead build angle when entering build phase
  useEffect(() => {
    camera.position.set(6.5, 8.5, 8.5);
    camera.lookAt(0, 0, 0);
  }, [camera]);

  const openSockets = useMemo(
    () => (removeMode ? [] : getOpenSockets(parts, activePartKind)),
    [parts, activePartKind, removeMode]
  );

  const blockedSet = useMemo(
    () =>
      new Set([
        ...diagnostics.blockedExhaustIds,
        ...diagnostics.blockedMuzzleIds,
        ...diagnostics.detachedIds,
      ]),
    [diagnostics]
  );

  const activePlacement = useMemo<SocketPlacementResult | null>(() => {
    if (removeMode || !hoveredSocket) return null;
    const rot = manualRotation ?? hoveredSocket.autoRotation;
    return evaluateSocketPlacement(
      parts,
      activePartKind,
      hoveredSocket.position,
      rot,
      mirrorX
    );
  }, [removeMode, hoveredSocket, manualRotation, parts, activePartKind, mirrorX]);

  useEffect(() => {
    onHoverPlacementChange(activePlacement);
  }, [activePlacement, onHoverPlacementChange]);

  const ghostColor =
    activePlacement?.status === "invalid"
      ? "#F43F5E"
      : activePlacement?.status === "warning"
        ? "#F59E0B"
        : "#34D399";

  const activeDef = getPartDefinition(activePartKind);

  const handleSocketClick = (e: ThreeEvent<MouseEvent>, socket: OpenSocket) => {
    e.stopPropagation();
    if (e.button !== 0 || removeMode) return;
    const rot = manualRotation ?? socket.autoRotation;
    const placement = evaluateSocketPlacement(
      parts,
      activePartKind,
      socket.position,
      rot,
      mirrorX
    );
    if (placement.status === "invalid") {
      playWarningSound();
      return;
    }
    onPlaceAtSocket(placement);
    setHoveredSocket(null);
  };

  return (
    <>
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.12}
        minDistance={5}
        maxDistance={24}
        maxPolarAngle={Math.PI / 2 - 0.08}
      />
      <Starfield anchorZ={0} />
      <LaunchpadDeck />

      {/* Placed Ship Parts */}
      {Object.entries(parts).map(([id, part]) => {
        const isCore = getPartDefinition(part.kind).ship?.isCore;
        const isRemoveHover = removeMode && hoveredRemoveId === id && !isCore;
        const isWarned = blockedSet.has(id);

        return (
          <group
            key={id}
            position={part.position}
            onPointerOver={(e) => {
              e.stopPropagation();
              if (removeMode && !isCore) {
                setHoveredRemoveId(id);
              }
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              if (hoveredRemoveId === id) {
                setHoveredRemoveId(null);
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (removeMode && !isCore) {
                onRemovePart(id);
                setHoveredRemoveId(null);
              }
            }}
            onContextMenu={(e) => {
              e.stopPropagation();
              e.nativeEvent.preventDefault();
              if (!isCore) {
                onRemovePart(id);
              }
            }}
          >
            <ShipPartMesh
              part={part}
              emissiveOverride={
                isRemoveHover
                  ? "#EF4444"
                  : isWarned
                    ? "#F59E0B"
                    : undefined
              }
              emissiveIntensity={
                isRemoveHover ? 0.65 : isWarned ? 0.45 : undefined
              }
            />
          </group>
        );
      })}

      {/* Glowing Open Snap Sockets */}
      {!removeMode &&
        openSockets.map((socket) => {
          const isHovered =
            hoveredSocket?.position[0] === socket.position[0] &&
            hoveredSocket?.position[1] === socket.position[1] &&
            hoveredSocket?.position[2] === socket.position[2];

          const nodeRadius = socket.isDeck ? 0.22 : 0.14;

          return (
            <group key={socket.position.join(",")} position={socket.position}>
              {/* Invisible generous hit sphere so clicking/tapping sockets is effortless */}
              <mesh
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredSocket(socket);
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  setHoveredSocket((prev) =>
                    prev &&
                    prev.position[0] === socket.position[0] &&
                    prev.position[1] === socket.position[1] &&
                    prev.position[2] === socket.position[2]
                      ? null
                      : prev
                  );
                }}
                onClick={(e) => handleSocketClick(e, socket)}
              >
                <sphereGeometry args={[0.42, 12, 12]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>

              {/* Visual glowing snap beacon */}
              {!isHovered && (
                <mesh>
                  <octahedronGeometry args={[nodeRadius, 0]} />
                  <meshBasicMaterial
                    color={socket.isDeck ? "#38BDF8" : "#818CF8"}
                    transparent
                    opacity={socket.isDeck ? 0.55 : 0.3}
                  />
                </mesh>
              )}
            </group>
          );
        })}

      {/* Magnetic Preview Ghost (+ Mirror Twin) */}
      {activePlacement && (
        <>
          <group position={activePlacement.position}>
            <ShipPartMesh
              part={{
                position: activePlacement.position,
                rotation: activePlacement.rotation,
                kind: activePartKind,
                color: activeDef.ship?.defaultColor ?? "#38BDF8",
                layer: "layer_1",
                material: "glossy",
              }}
              transparent
              opacity={0.65}
              emissiveOverride={ghostColor}
              emissiveIntensity={0.55}
              scale={1.03}
            />
          </group>
          {activePlacement.mirrorPosition && activePlacement.mirrorRotation && (
            <group position={activePlacement.mirrorPosition}>
              <ShipPartMesh
                part={{
                  position: activePlacement.mirrorPosition,
                  rotation: activePlacement.mirrorRotation,
                  kind: activePartKind,
                  color: activeDef.ship?.defaultColor ?? "#38BDF8",
                  layer: "layer_1",
                  material: "glossy",
                }}
                transparent
                opacity={0.5}
                emissiveOverride={ghostColor}
                emissiveIntensity={0.45}
                scale={1.03}
              />
            </group>
          )}
        </>
      )}
    </>
  );
};

// ── Flight Phase Scene (Stage 2: 2.5D Angled-Chase Asteroid Run) ──────────────

const ShipyardFlightScene: React.FC<{
  blueprintParts: Record<string, Part>;
  flightRunId: number;
  touchInputRef: React.MutableRefObject<FlightInput>;
  onFlightHudUpdate: (snapshot: FlightHudSnapshot) => void;
}> = ({ blueprintParts, flightRunId, touchInputRef, onFlightHudUpdate }) => {
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const hudTimerRef = useRef(0);
  const [, setRenderTick] = useState(0);

  const engine = useMemo(
    () =>
      new ShipFlightEngine(
        blueprintParts,
        {
          onLaser: () => playLaserSound(),
          onAsteroidDestroy: () => playExplosionSound(),
          onPartHit: () => playWarningSound(),
          onPartBreak: () => playExplosionSound(),
          onShipDestroyed: () => playExplosionSound(),
        },
        1337 + flightRunId * 97
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flightRunId]
  );

  // Keyboard listener for desktop piloting
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const asteroidGeo = useMemo(() => new THREE.DodecahedronGeometry(1, 0), []);
  const laserGeo = useMemo(() => new THREE.BoxGeometry(0.18, 0.18, 1.25), []);
  const flameGeo = useMemo(() => new THREE.ConeGeometry(0.28, 1.1, 8), []);

  useFrame((_, delta) => {
    const keys = keysRef.current;
    const touch = touchInputRef.current;

    let steer = touch.steer;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) steer = -1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) steer = 1;

    const boost =
      keys.has("KeyW") || keys.has("ArrowUp") || keys.has("ShiftLeft")
        ? 1
        : touch.boost;
    const fire = keys.has("Space") || keys.has("KeyJ") || touch.fire;

    engine.step(delta, { steer, boost, fire });

    // Smooth 2.5D angled chase camera with subtle impact shake
    const shakeX =
      engine.cameraShake > 0 ? (Math.random() - 0.5) * engine.cameraShake * 0.9 : 0;
    const shakeY =
      engine.cameraShake > 0 ? (Math.random() - 0.5) * engine.cameraShake * 0.6 : 0;

    const targetCamX = engine.x * 0.55 + shakeX;
    const targetCamY = 18.5 + shakeY;
    const targetCamZ = engine.z + 15.5;

    camera.position.x += (targetCamX - camera.position.x) * Math.min(1, delta * 7);
    camera.position.y += (targetCamY - camera.position.y) * Math.min(1, delta * 7);
    camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, delta * 9);
    camera.lookAt(engine.x * 0.5, 0, engine.z - 8);

    // Sync HUD at ~15Hz
    hudTimerRef.current += delta;
    if (hudTimerRef.current >= 0.065) {
      hudTimerRef.current = 0;
      const coreLive = engine.diagnostics.coreId
        ? engine.liveParts.get(engine.diagnostics.coreId)
        : undefined;
      onFlightHudUpdate({
        status: engine.status,
        distance: Math.floor(engine.distance),
        score: Math.floor(engine.score),
        asteroidsDestroyed: engine.asteroidsDestroyed,
        coreHp: coreLive?.hp ?? 0,
        maxCoreHp: coreLive?.maxHp ?? 4,
        partsAlive: engine.liveParts.size,
        partsLost: engine.partsLost,
        speed: Math.round(Math.hypot(engine.vx, engine.vz) * 10),
        thrustImbalance: engine.diagnostics.thrustImbalance,
        hasBlasters: engine.diagnostics.totalFirepower > 0,
      });
    }

    // Trigger lightweight scene re-render for dynamic entity lists
    setRenderTick((t) => (t + 1) % 100000);
  });

  const livePartsArray = Array.from(engine.liveParts.values());
  const blockedExhaust = new Set(engine.diagnostics.blockedExhaustIds);

  return (
    <>
      <Starfield anchorZ={engine.z} />

      {/* Corridor boundary guide rails */}
      <mesh position={[-25, -0.5, engine.z - 20]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.2, 160]} />
        <meshBasicMaterial color="#1E3A8A" transparent opacity={0.35} />
      </mesh>
      <mesh position={[25, -0.5, engine.z - 20]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.2, 160]} />
        <meshBasicMaterial color="#1E3A8A" transparent opacity={0.35} />
      </mesh>

      {/* Live Player Ship */}
      {engine.status === "flying" && (
        <group
          position={[engine.x, 0, engine.z]}
          rotation={[0, engine.yaw, engine.visualRoll]}
        >
          {livePartsArray.map((live) => {
            const isThruster =
              live.part.kind === "thruster" && !blockedExhaust.has(live.id);
            const exhaustDir: Position = isThruster
              ? rotateVectorByQuarterTurn([0, 0, 1], live.part.rotation)
              : [0, 0, 1];
            const flameLen = engine.boosting ? 1.55 : 0.75;

            return (
              <group key={live.id} position={live.localPos}>
                <ShipPartMesh
                  part={live.part}
                  emissiveOverride={live.hitFlash > 0 ? "#FFFFFF" : undefined}
                  emissiveIntensity={live.hitFlash > 0 ? 1.2 : undefined}
                />
                {/* Glowing rocket exhaust plume */}
                {isThruster && (
                  <mesh
                    geometry={flameGeo}
                    position={[
                      exhaustDir[0] * (0.65 + flameLen * 0.25),
                      exhaustDir[1] * (0.65 + flameLen * 0.25),
                      exhaustDir[2] * (0.65 + flameLen * 0.25),
                    ]}
                    rotation={[Math.PI / 2, 0, 0]}
                    scale={[1, flameLen, 1]}
                  >
                    <meshBasicMaterial
                      color={engine.boosting ? "#38BDF8" : "#FB923C"}
                      transparent
                      opacity={0.85}
                    />
                  </mesh>
                )}
              </group>
            );
          })}
        </group>
      )}

      {/* Laser Bolts */}
      {engine.lasers.map((bolt) => (
        <mesh
          key={bolt.id}
          geometry={laserGeo}
          position={[bolt.x, bolt.y, bolt.z]}
          rotation={[0, bolt.yaw, 0]}
        >
          <meshBasicMaterial color="#FDE047" />
        </mesh>
      ))}

      {/* Tumbling Asteroids */}
      {engine.asteroids.map((ast) => (
        <mesh
          key={ast.id}
          geometry={asteroidGeo}
          position={[ast.x, ast.y, ast.z]}
          rotation={[ast.rotX, ast.rotY, 0]}
          scale={ast.radius}
        >
          <meshStandardMaterial
            color={ast.hitFlash > 0 ? "#FDE047" : "#64748B"}
            roughness={0.85}
            metalness={0.1}
            emissive={ast.hitFlash > 0 ? "#F59E0B" : "#1E293B"}
            emissiveIntensity={ast.hitFlash > 0 ? 0.8 : 0.15}
          />
        </mesh>
      ))}

      {/* Sheared Wings & Explosion Debris */}
      {engine.debris.map((d) => (
        <mesh
          key={d.id}
          geometry={getPartGeometry(d.kind)}
          position={[d.x, d.y, d.z]}
          rotation={[d.rotX, d.rotY, d.rotZ]}
          scale={d.scale}
        >
          <meshStandardMaterial
            color={d.color}
            roughness={0.4}
            emissive={d.color}
            emissiveIntensity={0.35}
          />
        </mesh>
      ))}
    </>
  );
};

// ── Main Exported Canvas ──────────────────────────────────────────────────────

export const ShipyardCanvas: React.FC<ShipyardCanvasProps> = (props) => {
  return (
    <div className="relative h-full w-full select-none bg-[#060913]">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [6.5, 8.5, 8.5], fov: 45, near: 0.1, far: 300 }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <color attach="background" args={["#060913"]} />
        <fog attach="fog" args={["#060913", 48, 120]} />
        <ambientLight intensity={0.65} />
        <directionalLight
          position={[12, 22, 10]}
          intensity={1.35}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <directionalLight
          position={[-10, 6, -12]}
          intensity={0.55}
          color="#38BDF8"
        />

        {props.phase === "build" ? (
          <ShipyardBuildScene
            parts={props.parts}
            diagnostics={props.diagnostics}
            activePartKind={props.activePartKind}
            removeMode={props.removeMode}
            mirrorX={props.mirrorX}
            manualRotation={props.manualRotation}
            onPlaceAtSocket={props.onPlaceAtSocket}
            onRemovePart={props.onRemovePart}
            onHoverPlacementChange={props.onHoverPlacementChange}
          />
        ) : (
          <ShipyardFlightScene
            blueprintParts={props.parts}
            flightRunId={props.flightRunId}
            touchInputRef={props.touchInputRef}
            onFlightHudUpdate={props.onFlightHudUpdate}
          />
        )}
      </Canvas>
    </div>
  );
};
