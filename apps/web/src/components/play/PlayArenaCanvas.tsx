import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  DEFAULT_LAYER_ID,
  getAdjacentPosition,
  getArenaDropPosition,
  GUIDE_RUNNER_MODE_ID,
  getVisibleParts,
  snapPosition,
  type Assembly,
  type Command,
  type CursorPose,
  type EntityPose,
  type GameModeDefinition,
  type PlayerRole,
  type PlayerState,
  type Position,
  type SceneState,
  type SessionPhase,
} from "@blocks/core";
import { CubesRenderer, type CubeRenderItem } from "@/components/editor/Cubes";
import { playEraseSound, playPlaceSound } from "@/lib/sound";
import {
  createRunnerPhysics,
  RUNNER_HEIGHT,
  RUNNER_RADIUS,
  type RunnerPhysics,
  type RunnerTerrainPart,
} from "@/simulation/runnerPhysics";

export interface RunnerInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
}

interface PlayArenaCanvasProps {
  scene: SceneState;
  mode: GameModeDefinition;
  phase: SessionPhase;
  role: PlayerRole;
  selfId: string | null;
  players: Record<string, PlayerState>;
  remotePosesRef: React.MutableRefObject<Map<string, EntityPose>>;
  remoteCursorsRef: React.MutableRefObject<Map<string, CursorPose>>;
  runnerInputRef: React.MutableRefObject<RunnerInputState>;
  activeColor: string;
  canBuild: boolean;
  anchoredPlacement: boolean;
  getArenaTime: () => number;
  onWorldCommand: (command: Command) => void;
  onEntityPose: (pose: EntityPose) => void;
  onCursorPose: (cursor: CursorPose) => void;
  onGoalReached: () => void;
  onPlayerFell: () => void;
}

const NO_RAYCAST = () => null;
const RUNNER_SPEED = 7.5;

const GoalBeacon = ({ position }: { position: Position }) => {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    if (ringRef.current) {
      ringRef.current.rotation.y += delta * 1.6;
      ringRef.current.position.y =
        position[1] + 0.7 + Math.sin(performance.now() * 0.004) * 0.25;
    }
  });
  return (
    <group>
      <mesh
        position={[position[0], position[1] + 2.5, position[2]]}
        raycast={NO_RAYCAST}
      >
        <cylinderGeometry args={[0.35, 0.7, 6, 16, 1, true]} />
        <meshBasicMaterial
          color="#FBBF24"
          transparent
          opacity={0.28}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={ringRef} position={[position[0], position[1] + 0.7, position[2]]} raycast={NO_RAYCAST}>
        <torusGeometry args={[1.1, 0.14, 12, 28]} />
        <meshStandardMaterial
          color="#F59E0B"
          emissive="#F59E0B"
          emissiveIntensity={0.85}
        />
      </mesh>
    </group>
  );
};

const LocalRunnerController = ({
  mode,
  phase,
  parts,
  drops,
  getArenaTime,
  color,
  inputRef,
  onEntityPose,
  onGoalReached,
  onPlayerFell,
}: {
  mode: GameModeDefinition;
  phase: SessionPhase;
  parts: readonly RunnerTerrainPart[];
  drops: Assembly[];
  getArenaTime: () => number;
  color: string;
  inputRef: React.MutableRefObject<RunnerInputState>;
  onEntityPose: (pose: EntityPose) => void;
  onGoalReached: () => void;
  onPlayerFell: () => void;
}) => {
  const { camera } = useThree();
  const meshRef = useRef<THREE.Group>(null);
  const posRef = useRef(new THREE.Vector3(...mode.spawnPosition));
  const velRef = useRef(new THREE.Vector3(0, 0, 0));
  const yawRef = useRef(Math.PI);
  const groundedRef = useRef(false);
  const lastSendRef = useRef(0);
  const goalSentRef = useRef(false);
  const physicsRef = useRef<RunnerPhysics | null>(null);
  const partsRef = useRef(parts);
  partsRef.current = parts;

  // Reset runner to Start Pad on new round / mode change
  useEffect(() => {
    posRef.current.set(...mode.spawnPosition);
    velRef.current.set(0, 0, 0);
    yawRef.current = Math.PI;
    groundedRef.current = false;
    goalSentRef.current = false;
    physicsRef.current?.reset(mode.spawnPosition);
  }, [mode.id, mode.spawnPosition, phase]);

  useEffect(() => {
    let disposed = false;
    let sim: RunnerPhysics | null = null;
    void createRunnerPhysics(mode.spawnPosition).then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      sim = created;
      physicsRef.current = created;
      created.setParts(partsRef.current);
      created.reset([posRef.current.x, posRef.current.y, posRef.current.z]);
    });
    return () => {
      disposed = true;
      sim?.dispose();
      if (physicsRef.current === sim) physicsRef.current = null;
    };
  }, [mode.id, mode.spawnPosition]);

  useEffect(() => {
    physicsRef.current?.setParts(parts);
  }, [parts]);

  // Keyboard listeners for WASD / Arrows + Space
  useEffect(() => {
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") inputRef.current.forward = down;
      if (k === "s" || k === "arrowdown") inputRef.current.backward = down;
      if (k === "a" || k === "arrowleft") inputRef.current.left = down;
      if (k === "d" || k === "arrowright") inputRef.current.right = down;
      if (k === " ") {
        if (down) e.preventDefault();
        inputRef.current.jump = down;
      }
    };
    const handleDown = onKey(true);
    const handleUp = onKey(false);
    window.addEventListener("keydown", handleDown);
    window.addEventListener("keyup", handleUp);
    return () => {
      window.removeEventListener("keydown", handleDown);
      window.removeEventListener("keyup", handleUp);
    };
  }, [inputRef]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const pos = posRef.current;
    const vel = velRef.current;
    const inp = inputRef.current;
    const nowMs = getArenaTime();
    const overlaps = (x: number, y: number, z: number, [bx, by, bz]: Position) =>
      Math.abs(x - bx) < RUNNER_RADIUS + 0.5 &&
      Math.abs(z - bz) < RUNNER_RADIUS + 0.5 &&
      y + 0.02 < by + 0.5 &&
      y + RUNNER_HEIGHT - 0.05 > by - 0.5;

    const canMove = phase === "playing" || phase === "lobby";
    const moveX = canMove ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
    const moveZ = canMove ? (inp.backward ? 1 : 0) - (inp.forward ? 1 : 0) : 0;

    if (moveX !== 0 || moveZ !== 0) {
      const len = Math.hypot(moveX, moveZ);
      vel.x = (moveX / len) * RUNNER_SPEED;
      vel.z = (moveZ / len) * RUNNER_SPEED;
      yawRef.current = Math.atan2(vel.x, vel.z);
    } else {
      vel.x *= Math.exp(-14 * dt);
      vel.z *= Math.exp(-14 * dt);
    }

    const physics = physicsRef.current;
    if (physics) {
      const landedDrops = new Map<string, Position>();
      for (const drop of drops) {
        const point = getArenaDropPosition(drop, nowMs);
        if (point && point[1] === drop.parts.cube?.props?.landingY) {
          landedDrops.set(drop.id, point);
        }
      }
      physics.setLandedDrops(landedDrops);
      const pose = physics.step(dt, vel.x, vel.z, canMove && inp.jump);
      pos.set(pose.position[0], pose.position[1], pose.position[2]);
      vel.y = pose.velocity[1];
      if (moveX === 0 && moveZ === 0) {
        vel.x = pose.velocity[0];
        vel.z = pose.velocity[2];
      }
      groundedRef.current = pose.grounded;
    }

    const hitByDrop = phase === "playing" && drops.some((drop) => {
      const point = getArenaDropPosition(drop, nowMs);
      return point && point[1] !== drop.parts.cube?.props?.landingY &&
        overlaps(pos.x, pos.y, pos.z, point);
    });

    // Fall respawn
    if (pos.y < mode.fallY || hitByDrop) {
      pos.set(...mode.spawnPosition);
      vel.set(0, 0, 0);
      groundedRef.current = false;
      physicsRef.current?.reset(mode.spawnPosition);
      if (phase === "playing") onPlayerFell();
    }

    // Goal check
    if (phase === "playing" && !goalSentRef.current) {
      const dist = Math.hypot(
        pos.x - mode.goalPosition[0],
        pos.y - mode.goalPosition[1],
        pos.z - mode.goalPosition[2]
      );
      if (dist <= mode.goalRadius) {
        goalSentRef.current = true;
        onGoalReached();
      }
    }

    // Update local avatar mesh
    if (meshRef.current) {
      meshRef.current.position.copy(pos);
      meshRef.current.rotation.y = yawRef.current;
    }

    // Smooth 3rd-person follow camera behind Runner looking toward Goal
    const desiredCam = new THREE.Vector3(pos.x, pos.y + 7.5, pos.z + 10.5);
    camera.position.lerp(desiredCam, 1 - Math.exp(-8 * dt));
    camera.lookAt(pos.x, pos.y + 1.1, pos.z - 2);

    // Broadcast ephemeral pose at 20Hz (50ms)
    const now = performance.now();
    if (now - lastSendRef.current >= 50) {
      lastSendRef.current = now;
      onEntityPose({
        position: [pos.x, pos.y, pos.z],
        velocity: [vel.x, vel.y, vel.z],
        yaw: yawRef.current,
        grounded: groundedRef.current,
        ts: Date.now(),
      });
    }
  });

  return (
    <group ref={meshRef} position={mode.spawnPosition}>
      {/* Stylized voxel runner character */}
      <mesh position={[0, 0.55, 0]} castShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.68, 0.9, 0.55]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, 1.22, 0]} castShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.52, 0.48, 0.52]} />
        <meshStandardMaterial color="#F8FAFC" />
      </mesh>
      <mesh position={[0, 1.25, 0.27]} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.32, 0.12, 0.04]} />
        <meshBasicMaterial color="#0F172A" />
      </mesh>
    </group>
  );
};

const RemotePlayersLayer = ({
  selfId,
  players,
  remotePosesRef,
  remoteCursorsRef,
  guideMode,
}: {
  selfId: string | null;
  players: Record<string, PlayerState>;
  remotePosesRef: React.MutableRefObject<Map<string, EntityPose>>;
  remoteCursorsRef: React.MutableRefObject<Map<string, CursorPose>>;
  guideMode: boolean;
}) => {
  const avatarRefs = useRef<Map<string, THREE.Group>>(new Map());
  const cursorRefs = useRef<Map<string, THREE.Mesh>>(new Map());

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const alpha = 1 - Math.exp(-16 * dt);

    for (const [id, group] of avatarRefs.current.entries()) {
      const pose = remotePosesRef.current.get(id);
      if (!pose) {
        group.visible = false;
        continue;
      }
      group.visible = true;
      group.position.lerp(
        new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]),
        alpha
      );
      group.rotation.y = pose.yaw;
    }

    for (const [id, mesh] of cursorRefs.current.entries()) {
      const cursor = remoteCursorsRef.current.get(id);
      if (!cursor?.position) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.lerp(
        new THREE.Vector3(
          cursor.position[0],
          cursor.position[1],
          cursor.position[2]
        ),
        alpha
      );
    }
  });

  const remotePlayers = Object.values(players).filter((p) => p.id !== selfId && p.connected);

  return (
    <>
      {remotePlayers.map((p) => (
        <group key={p.id}>
          {p.role === "runner" && (
            <group
              visible={false}
              ref={(el) => {
                if (el) avatarRefs.current.set(p.id, el);
                else avatarRefs.current.delete(p.id);
              }}
            >
              <mesh position={[0, 0.55, 0]} castShadow raycast={NO_RAYCAST}>
                <boxGeometry args={[0.68, 0.9, 0.55]} />
                <meshStandardMaterial color={p.color} />
              </mesh>
              <mesh position={[0, 1.22, 0]} castShadow raycast={NO_RAYCAST}>
                <boxGeometry args={[0.52, 0.48, 0.52]} />
                <meshStandardMaterial color="#F8FAFC" />
              </mesh>
            </group>
          )}
          {p.role === "architect" && (
            <mesh
              visible={false}
              ref={(el) => {
                if (el) cursorRefs.current.set(p.id, el);
                else cursorRefs.current.delete(p.id);
              }}
              raycast={NO_RAYCAST}
            >
              {guideMode
                ? <octahedronGeometry args={[0.48]} />
                : <boxGeometry args={[1.04, 1.04, 1.04]} />}
              <meshBasicMaterial
                color="#38BDF8"
                transparent
                opacity={0.42}
                wireframe={false}
              />
            </mesh>
          )}
        </group>
      ))}
    </>
  );
};

const FallingCube = ({ drop, getArenaTime }: {
  drop: Assembly;
  getArenaTime: () => number;
}) => {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const position = getArenaDropPosition(drop, getArenaTime());
    mesh.visible = position !== null;
    if (position) mesh.position.set(...position);
  });
  return (
    <mesh ref={ref} visible={false} castShadow receiveShadow raycast={NO_RAYCAST}>
      <boxGeometry />
      <meshStandardMaterial color={drop.parts.cube?.color} roughness={0.35} />
    </mesh>
  );
};

export default function PlayArenaCanvas({
  scene,
  mode,
  phase,
  role,
  selfId,
  players,
  remotePosesRef,
  remoteCursorsRef,
  runnerInputRef,
  activeColor,
  canBuild,
  anchoredPlacement,
  getArenaTime,
  onWorldCommand,
  onEntityPose,
  onCursorPose,
  onGoalReached,
  onPlayerFell,
}: PlayArenaCanvasProps) {
  const [hoverPos, setHoverPos] = useState<Position | null>(null);
  const lastCursorSentRef = useRef(0);
  const [marker, setMarker] = useState<Position | null>(null);
  const guideMode = mode.id === GUIDE_RUNNER_MODE_ID;
  const canGuide = guideMode && role === "architect" && (phase === "lobby" || phase === "playing");
  useEffect(() => setMarker(null), [mode.id, phase, role]);
  const drops = useMemo(
    () => Object.values(scene.assemblies).filter((assembly) =>
      typeof assembly.parts.cube?.props?.arenaDrop === "number"
    ),
    [scene.assemblies]
  );

  const visibleParts = useMemo(() => getVisibleParts(scene), [scene]);
  const isArchitect = role === "architect";
  const selfColor = (selfId && players[selfId]?.color) || "#38BDF8";

  const emitCursor = (pos: Position | null) => {
    setHoverPos(pos);
    const now = performance.now();
    if (pos === null || now - lastCursorSentRef.current >= 80) {
      lastCursorSentRef.current = now;
      onCursorPose({ position: pos, partKind: "cube", color: activeColor });
    }
  };

  const resolvePlacement = (
    evt: ThreeEvent<PointerEvent | MouseEvent>
  ): { placePos: Position | null; hitCubeId: string | null } => {
    if (evt.object.name === "cube" && evt.faceIndex !== undefined && evt.faceIndex !== null) {
      const cubes = evt.object.userData?.cubes as CubeRenderItem[] | undefined;
      const item = evt.instanceId !== undefined ? cubes?.[evt.instanceId] : undefined;
      if (!item) return { placePos: null, hitCubeId: null };
      const adj = getAdjacentPosition(
        [item.position[0], item.position[1], item.position[2]],
        evt.faceIndex
      );
      return {
        placePos: adj ? snapPosition(adj, scene.bounds, 1) : null,
        hitCubeId: item.id,
      };
    }
    if (evt.object.name === "arena-floor") {
      const snapped = snapPosition(
        [evt.point.x, 0, evt.point.z],
        scene.bounds,
        1
      );
      return { placePos: snapped, hitCubeId: null };
    }
    return { placePos: null, hitCubeId: null };
  };

  const place = (position: Position) => {
    playPlaceSound();
    onWorldCommand({
      type: "add_parts",
      positions: [position],
      color: activeColor,
      material: "glossy",
      kind: "cube",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: anchoredPlacement },
    });
  };

  return (
    <Canvas
      shadows
      className="h-full w-full touch-none select-none"
      camera={{ fov: 48, position: [14, 16, 18], near: 0.2, far: 200 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <color attach="background" args={["#0B1120"]} />
      <fog attach="fog" args={["#0B1120", 35, 95]} />

      <hemisphereLight args={["#BAE6FD", "#1E293B", 0.9]} />
      <directionalLight
        castShadow
        position={[18, 28, 16]}
        intensity={1.35}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
      />

      {/* Invisible build plane at y = -0.5 for Architect snapping over gaps */}
      {isArchitect && !guideMode && (
        <mesh
          name="arena-floor"
          position={[0, -0.5, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          onPointerMove={(e) => {
            if (!canBuild) return;
            e.stopPropagation();
            const { placePos } = resolvePlacement(e);
            emitCursor(placePos);
          }}
          onPointerOut={() => emitCursor(null)}
          onClick={(e) => {
            if (!canBuild || e.delta > 8) return;
            e.stopPropagation();
            const { placePos } = resolvePlacement(e);
            if (!placePos) return;
            place(placePos);
          }}
        >
          <planeGeometry args={[28, 32]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {/* Subtle architectural reference grid under the void */}
      <gridHelper
        args={[28, 28, "#334155", "#1E293B"]}
        position={[0, -0.51, 0]}
        raycast={NO_RAYCAST}
      />

      {/* Live 3D Arena Blocks */}
      <group
        onPointerMove={(e) => {
          if (!isArchitect || !canBuild) return;
          e.stopPropagation();
          const { placePos } = resolvePlacement(e);
          emitCursor(placePos);
        }}
        onPointerOut={() => {
          if (isArchitect && !guideMode) emitCursor(null);
        }}
        onClick={(e) => {
          if ((!canBuild && !canGuide) || e.delta > 8) return;
          e.stopPropagation();
          const { placePos, hitCubeId } = resolvePlacement(e);
          if (canGuide) {
            const hit = hitCubeId ? scene.parts[hitCubeId] : undefined;
            if (!hit || !hitCubeId) return;
            if (hit.props?.guideGate) {
              playEraseSound();
              onWorldCommand({ type: "remove_parts", ids: [hitCubeId] });
              return;
            }
            const [x, y, z] = hit.position;
            const position: Position = [x, y + 0.95, z];
            setMarker(position);
            onCursorPose({ position, partKind: "guide" });
            return;
          }
          if (placePos) place(placePos);
        }}
        onContextMenu={(e) => {
          if (!isArchitect || !canBuild) return;
          e.nativeEvent.preventDefault();
          if (e.delta > 8) return;
          e.stopPropagation();
          const { hitCubeId } = resolvePlacement(e);
          if (!hitCubeId) return;
          playEraseSound();
          onWorldCommand({
            type: "remove_parts",
            ids: [hitCubeId],
          });
        }}
      >
        <CubesRenderer data={visibleParts} />
      </group>

      {/* Architect's local hover ghost */}
      {isArchitect && canBuild && hoverPos && (
        <mesh position={hoverPos} raycast={NO_RAYCAST}>
          <boxGeometry args={[1.02, 1.02, 1.02]} />
          <meshBasicMaterial color={activeColor} transparent opacity={0.5} />
        </mesh>
      )}

      {drops.map((drop) => (
        <FallingCube key={drop.id} drop={drop} getArenaTime={getArenaTime} />
      ))}
      {canGuide && marker && (
        <mesh position={marker} raycast={NO_RAYCAST}>
          <octahedronGeometry args={[0.48]} />
          <meshBasicMaterial color="#38BDF8" />
        </mesh>
      )}
      <GoalBeacon position={mode.goalPosition} />

      {/* Local Runner character + follow cam */}
      {role === "runner" && (
        <LocalRunnerController
          mode={mode}
          phase={phase}
          parts={visibleParts}
          drops={drops}
          getArenaTime={getArenaTime}
          color={selfColor}
          inputRef={runnerInputRef}
          onEntityPose={onEntityPose}
          onGoalReached={onGoalReached}
          onPlayerFell={onPlayerFell}
        />
      )}

      {/* Remote Players & Architect God-Hand */}
      <RemotePlayersLayer
        selfId={selfId}
        players={players}
        remotePosesRef={remotePosesRef}
        remoteCursorsRef={remoteCursorsRef}
        guideMode={guideMode}
      />

      {/* Architect & Spectator Potter's Wheel Orbit Camera */}
      {role !== "runner" && (
        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          target={[0, 1, 0]}
          minDistance={8}
          maxDistance={46}
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
      )}
    </Canvas>
  );
}
