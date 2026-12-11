import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  analyzeShip,
  CONTRAPTION_ARENA_RADIUS,
  createShipSceneFromBlueprint,
  getVisibleParts,
  type Assembly,
  type BoltEvent,
  type EntityPose,
  type PlayerState,
  type SceneState,
  type SessionPhase,
} from "@blocks/core";
import { CubesRenderer } from "@/components/editor/Cubes";
import { BlocksViewport } from "@/components/viewport";
import { playEraseSound, playLaunchSound } from "@/lib/sound";

export interface ArenaControlInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
}

export interface ArenaHudState {
  hp: number;
  maxHp: number;
  eliminated: boolean;
  botHp: number | null;
}

interface ActiveBolt {
  id: string;
  ownerId: string;
  pos: [number, number, number];
  dir: [number, number, number];
  color: string;
  ttl: number;
}

interface ContraptionArenaCanvasProps {
  scene: SceneState;
  phase: SessionPhase;
  selfId: string | null;
  players: Record<string, PlayerState>;
  eliminatedIds: readonly string[];
  remotePosesRef: React.MutableRefObject<Map<string, EntityPose>>;
  remoteBoltsRef: React.MutableRefObject<Array<{ playerId: string; bolt: BoltEvent }>>;
  inputRef: React.MutableRefObject<ArenaControlInput>;
  onLocalPose: (pose: EntityPose) => void;
  onFireBolt: (bolt: BoltEvent) => void;
  onEliminated: () => void;
  onHudUpdate: (hud: ArenaHudState) => void;
}

const CONTRAPTION_SCALE = 0.42;
const BOLT_SPEED = 28;

const AssemblyShipMesh = ({
  assembly,
  accentColor,
}: {
  assembly: Assembly;
  accentColor?: string;
}) => {
  const items = useMemo(
    () =>
      Object.entries(assembly.parts).map(([id, part]) => ({
        id,
        ...part,
      })),
    [assembly.parts]
  );

  return (
    <group scale={CONTRAPTION_SCALE}>
      <CubesRenderer data={items} />
      {accentColor && (
        <mesh position={[0, -0.7, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.4, 1.85, 24]} />
          <meshBasicMaterial
            color={accentColor}
            transparent
            opacity={0.75}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
};

const ArenaSimulationContent = ({
  scene,
  phase,
  selfId,
  players,
  eliminatedIds,
  remotePosesRef,
  remoteBoltsRef,
  inputRef,
  onLocalPose,
  onFireBolt,
  onEliminated,
  onHudUpdate,
}: ContraptionArenaCanvasProps) => {
  const { camera } = useThree();
  const arenaParts = useMemo(() => getVisibleParts(scene), [scene]);
  const selfAssembly = selfId ? scene.assemblies[selfId] : undefined;
  const selfStats = useMemo(
    () => (selfAssembly ? analyzeShip(selfAssembly.parts) : null),
    [selfAssembly]
  );

  const activePlayerIds = useMemo(
    () =>
      Object.values(players)
        .filter((p) => p.connected && p.role === "player")
        .map((p) => p.id),
    [players]
  );
  const isSoloPractice = activePlayerIds.length <= 1;

  const botAssembly = useMemo<Assembly>(
    () => ({
      id: "__arena_bot__",
      name: "Training Drone",
      parts: createShipSceneFromBlueprint("dart").parts,
      transform: {
        position: [0, 2.2, -8.5],
        quaternion: [0, 0, 0, 1],
        scale: 1,
      },
      physicsMode: "dynamic",
    }),
    []
  );

  // Local ship kinematic state
  const localPosRef = useRef<[number, number, number]>([0, 2.2, 8.5]);
  const localVelRef = useRef<[number, number, number]>([0, 0, 0]);
  const localYawRef = useRef<number>(0);
  const localHpRef = useRef<number>(100);
  const localMaxHpRef = useRef<number>(100);
  const eliminatedSentRef = useRef<boolean>(false);
  const fireCooldownRef = useRef<number>(0);
  const lastPoseBroadcastRef = useRef<number>(0);
  const lastHudSyncRef = useRef<number>(0);

  // Solo AI rival state
  const botPosRef = useRef<[number, number, number]>([0, 2.2, -8.5]);
  const botVelRef = useRef<[number, number, number]>([0, 0, 0]);
  const botYawRef = useRef<number>(Math.PI);
  const botHpRef = useRef<number>(80);
  const botFireTimerRef = useRef<number>(1.2);

  // Mesh refs
  const shipGroupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const botGroupRef = useRef<THREE.Group | null>(null);
  const boltsRef = useRef<ActiveBolt[]>([]);
  const [renderedBolts, setRenderedBolts] = useState<ActiveBolt[]>([]);

  // Reset local ship when entering countdown/playing or when spawn transform updates
  useEffect(() => {
    const startPos = selfAssembly?.transform.position ?? [0, 2.2, 8.5];
    const q = selfAssembly?.transform.quaternion ?? [0, 0, 0, 1];
    const startYaw = 2 * Math.atan2(q[1], q[3]);
    localPosRef.current = [startPos[0], startPos[1], startPos[2]];
    localVelRef.current = [0, 0, 0];
    localYawRef.current = startYaw;

    const maxHp = Math.max(60, (selfStats?.totalHp ?? 8) * 10);
    localMaxHpRef.current = maxHp;
    localHpRef.current = maxHp;
    eliminatedSentRef.current = false;

    botPosRef.current = [0, 2.2, -8.5];
    botVelRef.current = [0, 0, 0];
    botYawRef.current = Math.PI;
    botHpRef.current = 80;
    boltsRef.current = [];
    setRenderedBolts([]);

    onHudUpdate({
      hp: maxHp,
      maxHp,
      eliminated: false,
      botHp: isSoloPractice ? 80 : null,
    });
  }, [phase === "countdown", selfAssembly?.id, selfStats?.totalHp, isSoloPractice, onHudUpdate]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    // 1. Ingest remote blaster bolts
    if (remoteBoltsRef.current.length > 0) {
      const incoming = remoteBoltsRef.current.splice(0);
      for (const item of incoming) {
        boltsRef.current.push({
          id: item.bolt.id,
          ownerId: item.playerId,
          pos: [...item.bolt.origin],
          dir: [...item.bolt.direction],
          color: item.bolt.color,
          ttl: 2.0,
        });
      }
    }

    // 2. Step local player contraption during playing
    const selfEliminated =
      eliminatedSentRef.current ||
      (selfId !== null && eliminatedIds.includes(selfId));

    if (phase === "playing" && selfId && !selfEliminated) {
      const input = inputRef.current;
      const mass = Math.max(2, selfStats?.totalMass ?? 4);
      const thrust = Math.max(12, (selfStats?.totalThrust ?? 10) * 1.4);
      const turnRate = Math.min(4.2, Math.max(1.8, (selfStats?.totalTurnTorque ?? 6) * 0.35));
      const accel = Math.min(24, (thrust / mass) * 4.5);

      if (input.left) localYawRef.current += turnRate * dt;
      if (input.right) localYawRef.current -= turnRate * dt;

      const yaw = localYawRef.current;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);

      if (input.forward) {
        localVelRef.current[0] += fwdX * accel * dt;
        localVelRef.current[2] += fwdZ * accel * dt;
      }
      if (input.backward) {
        localVelRef.current[0] -= fwdX * accel * 0.55 * dt;
        localVelRef.current[2] -= fwdZ * accel * 0.55 * dt;
      }

      // Hover drag
      const drag = Math.exp(-2.1 * dt);
      localVelRef.current[0] *= drag;
      localVelRef.current[2] *= drag;

      localPosRef.current[0] += localVelRef.current[0] * dt;
      localPosRef.current[2] += localVelRef.current[2] * dt;

      // Ring-out gravity when outside the platform radius
      const radialDist = Math.hypot(
        localPosRef.current[0],
        localPosRef.current[2]
      );
      if (radialDist > CONTRAPTION_ARENA_RADIUS) {
        localVelRef.current[1] -= 24 * dt;
        localPosRef.current[1] += localVelRef.current[1] * dt;
      } else {
        localPosRef.current[1] = 2.0 + Math.sin(performance.now() * 0.005) * 0.12;
        localVelRef.current[1] = 0;
      }

      // Fire blaster bolts
      fireCooldownRef.current = Math.max(0, fireCooldownRef.current - dt);
      const firepower = Math.max(1, selfStats?.totalFirepower ?? 0);
      const fireInterval = Math.max(0.18, 0.48 - firepower * 0.07);
      if (input.fire && fireCooldownRef.current <= 0) {
        fireCooldownRef.current = fireInterval;
        const origin: [number, number, number] = [
          localPosRef.current[0] + fwdX * 1.5,
          localPosRef.current[1] + 0.1,
          localPosRef.current[2] + fwdZ * 1.5,
        ];
        const bolt: BoltEvent = {
          id: `${selfId}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          origin,
          direction: [fwdX, 0, fwdZ],
          color: players[selfId]?.color ?? "#FACC15",
          ts: Date.now(),
        };
        boltsRef.current.push({
          id: bolt.id,
          ownerId: selfId,
          pos: [...origin],
          dir: [fwdX, 0, fwdZ],
          color: bolt.color,
          ttl: 2.0,
        });
        onFireBolt(bolt);
        playLaunchSound();
      }

      // Check elimination (ring-out fall or 0 HP)
      if (localPosRef.current[1] < -5.5 || localHpRef.current <= 0) {
        eliminatedSentRef.current = true;
        playEraseSound();
        onEliminated();
      }

      // Broadcast 20Hz pose
      const now = performance.now();
      if (now - lastPoseBroadcastRef.current >= 50) {
        lastPoseBroadcastRef.current = now;
        onLocalPose({
          position: [...localPosRef.current],
          velocity: [...localVelRef.current],
          yaw: localYawRef.current,
          grounded: radialDist <= CONTRAPTION_ARENA_RADIUS,
          ts: Date.now(),
        });
      }

      // Smooth chase camera behind local ship
      const desiredCamX = localPosRef.current[0] - fwdX * 13;
      const desiredCamZ = localPosRef.current[2] - fwdZ * 13;
      camera.position.lerp(
        new THREE.Vector3(desiredCamX, 11.5, desiredCamZ),
        Math.min(1, dt * 4.5)
      );
      camera.lookAt(
        localPosRef.current[0],
        1.5,
        localPosRef.current[2]
      );
    }

    // 3. Step solo practice bot if alone in the arena
    if (phase === "playing" && isSoloPractice && botHpRef.current > 0) {
      const dx = localPosRef.current[0] - botPosRef.current[0];
      const dz = localPosRef.current[2] - botPosRef.current[2];
      const targetYaw = Math.atan2(-dx, -dz);
      botYawRef.current = targetYaw;

      const dist = Math.hypot(dx, dz);
      const orbitDir = dist > 7 ? 1 : -0.4;
      const fwdX = -Math.sin(targetYaw);
      const fwdZ = -Math.cos(targetYaw);
      botVelRef.current[0] += (fwdX * orbitDir * 8 - fwdZ * 5) * dt;
      botVelRef.current[2] += (fwdZ * orbitDir * 8 + fwdX * 5) * dt;
      const botDrag = Math.exp(-2.2 * dt);
      botVelRef.current[0] *= botDrag;
      botVelRef.current[2] *= botDrag;
      botPosRef.current[0] += botVelRef.current[0] * dt;
      botPosRef.current[2] += botVelRef.current[2] * dt;

      // Keep bot inside arena unless blasted hard
      const botDist = Math.hypot(botPosRef.current[0], botPosRef.current[2]);
      if (botDist > CONTRAPTION_ARENA_RADIUS) {
        botHpRef.current = 0;
        playEraseSound();
      }

      botFireTimerRef.current -= dt;
      if (botFireTimerRef.current <= 0) {
        botFireTimerRef.current = 1.15;
        boltsRef.current.push({
          id: `bot_${Date.now()}`,
          ownerId: "__arena_bot__",
          pos: [
            botPosRef.current[0] + fwdX * 1.4,
            2.1,
            botPosRef.current[2] + fwdZ * 1.4,
          ],
          dir: [fwdX, 0, fwdZ],
          color: "#F43F5E",
          ttl: 2.0,
        });
      }

      if (botGroupRef.current) {
        botGroupRef.current.position.set(
          botPosRef.current[0],
          botPosRef.current[1],
          botPosRef.current[2]
        );
        botGroupRef.current.rotation.set(0, botYawRef.current, 0);
      }
    }

    // 4. Step all bolts & detect hits on local ship or solo bot
    let boltsChanged = false;
    const nextBolts: ActiveBolt[] = [];
    for (const bolt of boltsRef.current) {
      bolt.pos[0] += bolt.dir[0] * BOLT_SPEED * dt;
      bolt.pos[2] += bolt.dir[2] * BOLT_SPEED * dt;
      bolt.ttl -= dt;
      if (bolt.ttl <= 0) {
        boltsChanged = true;
        continue;
      }

      // Hit check on local ship
      if (
        phase === "playing" &&
        selfId &&
        bolt.ownerId !== selfId &&
        !selfEliminated
      ) {
        const hitDist = Math.hypot(
          bolt.pos[0] - localPosRef.current[0],
          bolt.pos[2] - localPosRef.current[2]
        );
        if (hitDist < 1.65) {
          localHpRef.current = Math.max(0, localHpRef.current - 12);
          localVelRef.current[0] += bolt.dir[0] * 9.5;
          localVelRef.current[2] += bolt.dir[2] * 9.5;
          playEraseSound();
          boltsChanged = true;
          continue;
        }
      }

      // Hit check on solo practice bot
      if (
        phase === "playing" &&
        isSoloPractice &&
        bolt.ownerId !== "__arena_bot__" &&
        botHpRef.current > 0
      ) {
        const hitDist = Math.hypot(
          bolt.pos[0] - botPosRef.current[0],
          bolt.pos[2] - botPosRef.current[2]
        );
        if (hitDist < 1.75) {
          botHpRef.current = Math.max(0, botHpRef.current - 16);
          botVelRef.current[0] += bolt.dir[0] * 12;
          botVelRef.current[2] += bolt.dir[2] * 12;
          playEraseSound();
          boltsChanged = true;
          continue;
        }
      }

      nextBolts.push(bolt);
    }
    boltsRef.current = nextBolts;
    if (boltsChanged || nextBolts.length > 0) {
      setRenderedBolts([...nextBolts]);
    }

    // 5. Update ship group transforms (local + remote)
    for (const [id, group] of shipGroupRefs.current.entries()) {
      if (id === selfId) {
        group.position.set(
          localPosRef.current[0],
          localPosRef.current[1],
          localPosRef.current[2]
        );
        group.rotation.set(0, localYawRef.current, 0);
      } else {
        const remote = remotePosesRef.current.get(id);
        if (remote) {
          group.position.lerp(
            new THREE.Vector3(
              remote.position[0],
              remote.position[1],
              remote.position[2]
            ),
            Math.min(1, dt * 15)
          );
          group.rotation.set(0, remote.yaw, 0);
        }
      }
    }

    // 6. Periodic HUD refresh (~8Hz)
    const now = performance.now();
    if (now - lastHudSyncRef.current >= 120) {
      lastHudSyncRef.current = now;
      onHudUpdate({
        hp: Math.round(localHpRef.current),
        maxHp: localMaxHpRef.current,
        eliminated: selfEliminated,
        botHp: isSoloPractice ? Math.round(botHpRef.current) : null,
      });
    }
  });

  const assemblies = Object.values(scene.assemblies);

  return (
    <>
      <ambientLight intensity={Math.PI * 0.45} />
      <directionalLight castShadow position={[14, 26, 12]} intensity={Math.PI * 0.9} />
      <pointLight position={[0, 8, 0]} intensity={Math.PI * 0.5} color="#38BDF8" />

      {/* Arena Terrain */}
      <CubesRenderer data={arenaParts} />

      {/* Ring-out Danger Halo */}
      <mesh position={[0, 0.55, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[CONTRAPTION_ARENA_RADIUS - 0.25, CONTRAPTION_ARENA_RADIUS + 0.15, 48]} />
        <meshBasicMaterial
          color="#F97316"
          transparent
          opacity={0.55}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Player Contraptions */}
      {assemblies.map((assembly) => {
        if (eliminatedIds.includes(assembly.id)) return null;
        const owner = players[assembly.id];
        return (
          <group
            key={assembly.id}
            ref={(el) => {
              if (el) shipGroupRefs.current.set(assembly.id, el);
              else shipGroupRefs.current.delete(assembly.id);
            }}
            position={assembly.transform.position}
            quaternion={assembly.transform.quaternion}
          >
            <AssemblyShipMesh
              assembly={assembly}
              accentColor={owner?.color ?? "#38BDF8"}
            />
          </group>
        );
      })}

      {/* Solo Practice Bot */}
      {isSoloPractice && phase === "playing" && botHpRef.current > 0 && (
        <group
          ref={botGroupRef}
          position={botPosRef.current}
          rotation={[0, botYawRef.current, 0]}
        >
          <AssemblyShipMesh assembly={botAssembly} accentColor="#F43F5E" />
        </group>
      )}

      {/* Active Blaster Bolts */}
      {renderedBolts.map((bolt) => (
        <mesh key={bolt.id} position={bolt.pos}>
          <sphereGeometry args={[0.28, 10, 10]} />
          <meshStandardMaterial
            color={bolt.color}
            emissive={bolt.color}
            emissiveIntensity={2.5}
          />
        </mesh>
      ))}

      {phase !== "playing" && (
        <OrbitControls
          makeDefault
          target={[0, 1, 0]}
          autoRotate
          autoRotateSpeed={1.2}
          maxPolarAngle={Math.PI / 2.1}
        />
      )}
    </>
  );
};

export default function ContraptionArenaCanvas(
  props: ContraptionArenaCanvasProps
) {
  return (
    <BlocksViewport
      visualStyle="studio"
      lighting="custom"
      background="#070B14"
      fog={["#070B14", 35, 90]}
      dpr={[1, 2]}
      camera={{ fov: 50, position: [0, 16, 22] }}
      className="h-full w-full"
    >
      <ArenaSimulationContent {...props} />
    </BlocksViewport>
  );
}
