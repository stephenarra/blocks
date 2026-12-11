import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  analyzeShip,
  buildAssemblyTopology,
  createInitialScrapyardSalvage,
  createScrapyardBossAssembly,
  findBestSalvageSocket,
  getPartDefinition,
  getVisibleParts,
  SCRAPYARD_ARENA_RADIUS,
  type Assembly,
  type BoltEvent,
  type EntityPose,
  type MagnetPulseEvent,
  type OpenSocket,
  type Part,
  type PlayerState,
  type Position,
  type QuarterTurn,
  type SalvagePickup,
  type SceneState,
  type SessionPhase,
} from "@blocks/core";
import { CubesRenderer } from "@/components/editor/Cubes";
import { BlocksViewport } from "@/components/viewport";
import { playEraseSound, playLaunchSound } from "@/lib/sound";
import {
  createSimulationRuntime,
  type LiveSalvageBody,
  type SimulationRuntime,
} from "@/simulation";

export interface ScrapyardControlInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
  magnetPulseRequested: boolean;
}

export interface ScrapyardHudState {
  hp: number;
  maxHp: number;
  eliminated: boolean;
  partCount: number;
  salvagedCount: number;
  mass: number;
  magnetCooldownRatio: number; // 0 = ready, 1 = just fired
  salvageInRange: number;
  botHp: number | null;
  botPartsRemaining: number | null;
  activeRingRadius: number;
}

export interface IncomingSalvageClaim {
  salvageId: string;
  claimerId: string;
  attachedPartId: string;
  part: Part;
  socketPosition: Position;
  rotation: QuarterTurn;
}

interface ScrapyardArenaCanvasProps {
  scene: SceneState;
  phase: SessionPhase;
  selfId: string | null;
  isLocalMode: boolean;
  players: Record<string, PlayerState>;
  eliminatedIds: readonly string[];
  remotePosesRef: React.MutableRefObject<Map<string, EntityPose>>;
  remoteBoltsRef: React.MutableRefObject<Array<{ playerId: string; bolt: BoltEvent }>>;
  incomingSalvageSpawnsRef: React.MutableRefObject<SalvagePickup[]>;
  incomingSalvageClaimsRef: React.MutableRefObject<IncomingSalvageClaim[]>;
  incomingMagnetPulsesRef: React.MutableRefObject<
    Array<{ playerId: string; pulse: MagnetPulseEvent }>
  >;
  inputRef: React.MutableRefObject<ScrapyardControlInput>;
  onLocalPose: (pose: EntityPose) => void;
  onFireBolt: (bolt: BoltEvent) => void;
  onSalvageSpawn: (pickup: SalvagePickup) => void;
  onSalvageClaim: (
    salvageId: string,
    socketPosition: Position,
    rotation: QuarterTurn
  ) => void;
  onLocalSalvageAttached?: (partId: string, part: Part) => void;
  onMagnetPulse: (pulse: MagnetPulseEvent) => void;
  onSalvageToast: (message: string) => void;
  onEliminated: () => void;
  onHudUpdate: (hud: ScrapyardHudState) => void;
}

interface ActiveBolt {
  id: string;
  ownerId: string;
  pos: [number, number, number];
  dir: [number, number, number];
  color: string;
  ttl: number;
}

interface PulseRingFx {
  id: string;
  origin: Position;
  maxRadius: number;
  age: number;
  duration: number;
  color: string;
}

const ASSEMBLY_SCALE = 0.5;
const BOLT_SPEED = 26;
const PASSIVE_MAGNET_RADIUS = 4.6;
const SNAP_CAPTURE_RADIUS = 2.25;
const MAGNET_PULSE_RADIUS = 9.0;
const MAGNET_PULSE_STRENGTH = 18;
const MAGNET_PULSE_COOLDOWN_SEC = 3.0;
const BOT_BODY_ID = "__scrapyard_boss_bot__";

const ContraptionMesh = ({
  parts,
  accentColor,
  highlightedSocket,
}: {
  parts: Record<string, Part>;
  accentColor?: string;
  highlightedSocket?: OpenSocket | null;
}) => {
  const items = useMemo(
    () =>
      Object.entries(parts).map(([id, part]) => ({
        id,
        ...part,
      })),
    [parts]
  );

  return (
    <group scale={ASSEMBLY_SCALE}>
      <CubesRenderer data={items} />
      {accentColor && (
        <mesh position={[0, -0.75, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.5, 1.95, 24]} />
          <meshBasicMaterial
            color={accentColor}
            transparent
            opacity={0.7}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {highlightedSocket && (
        <group position={highlightedSocket.position}>
          <mesh>
            <boxGeometry args={[1.08, 1.08, 1.08]} />
            <meshBasicMaterial
              color="#22D3EE"
              wireframe
              transparent
              opacity={0.95}
            />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.32, 12, 12]} />
            <meshBasicMaterial color="#34D399" transparent opacity={0.75} />
          </mesh>
        </group>
      )}
    </group>
  );
};

const SalvagePickupMesh = ({
  body,
  isOnOwnerCooldown,
}: {
  body: LiveSalvageBody;
  isOnOwnerCooldown: boolean;
}) => {
  const partItems = useMemo(
    () => [
      {
        id: body.pickup.id,
        ...body.pickup.part,
        position: [0, 0, 0] as Position,
      },
    ],
    [body.pickup.id, body.pickup.part]
  );

  return (
    <group position={body.position} quaternion={body.quaternion}>
      <group scale={0.58}>
        <CubesRenderer data={partItems} />
      </group>
      {/* Glowing rim ring showing collectable live salvage */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.52, 0.72, 20]} />
        <meshBasicMaterial
          color={isOnOwnerCooldown ? "#94A3B8" : "#22D3EE"}
          transparent
          opacity={isOnOwnerCooldown ? 0.35 : 0.88}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
};

const ScrapyardSimulationContent = ({
  scene,
  phase,
  selfId,
  isLocalMode,
  players,
  eliminatedIds,
  remotePosesRef,
  remoteBoltsRef,
  incomingSalvageSpawnsRef,
  incomingSalvageClaimsRef,
  incomingMagnetPulsesRef,
  inputRef,
  onLocalPose,
  onFireBolt,
  onSalvageSpawn,
  onSalvageClaim,
  onLocalSalvageAttached,
  onMagnetPulse,
  onSalvageToast,
  onEliminated,
  onHudUpdate,
}: ScrapyardArenaCanvasProps) => {
  const { camera } = useThree();
  const arenaParts = useMemo(() => getVisibleParts(scene), [scene]);

  const activePlayerIds = useMemo(
    () =>
      Object.values(players)
        .filter((p) => p.connected && p.role === "player")
        .map((p) => p.id),
    [players]
  );
  const isSoloPractice = isLocalMode || activePlayerIds.length <= 1;

  // Live Rapier runtime ref
  const runtimeRef = useRef<SimulationRuntime | null>(null);
  const [livePartsByAssembly, setLivePartsByAssembly] = useState<
    Record<string, Record<string, Part>>
  >({});
  const livePartsRef = useRef<Record<string, Record<string, Part>>>({});
  const [liveSalvage, setLiveSalvage] = useState<LiveSalvageBody[]>([]);
  const [highlightedSocket, setHighlightedSocket] = useState<OpenSocket | null>(
    null
  );
  const [pulseRings, setPulseRings] = useState<PulseRingFx[]>([]);

  // Local gameplay refs
  const localYawRef = useRef<number>(0);
  const localHpRef = useRef<number>(100);
  const localMaxHpRef = useRef<number>(100);
  const localSalvagedCountRef = useRef<number>(0);
  const eliminatedSentRef = useRef<boolean>(false);
  const fireCooldownRef = useRef<number>(0);
  const magnetCooldownRef = useRef<number>(0);
  const roundElapsedRef = useRef<number>(0);
  const lastPoseBroadcastRef = useRef<number>(0);
  const lastHudSyncRef = useRef<number>(0);
  const pendingClaimIdsRef = useRef<Set<string>>(new Set());
  const localAttachSeqRef = useRef<number>(0);

  // Solo AI Boss/Bot state
  const botHpRef = useRef<number>(120);
  const botFireTimerRef = useRef<number>(1.4);
  const botDamageAccumRef = useRef<number>(0);

  // Mesh & FX refs
  const shipGroupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const boltsRef = useRef<ActiveBolt[]>([]);
  const [renderedBolts, setRenderedBolts] = useState<ActiveBolt[]>([]);
  const pulseRingsRef = useRef<PulseRingFx[]>([]);

  // Boot / reboot Rapier physics world whenever a new round starts or scene resets
  useEffect(() => {
    let cancelled = false;

    const simScene: SceneState = {
      ...scene,
      assemblies: {},
    };

    const initialPartsMap: Record<string, Record<string, Part>> = {};
    for (const [id, asm] of Object.entries(scene.assemblies)) {
      simScene.assemblies[id] = {
        ...asm,
        transform: {
          ...asm.transform,
          scale: ASSEMBLY_SCALE,
        },
      };
      initialPartsMap[id] = { ...asm.parts };
    }

    if (isSoloPractice) {
      const boss = createScrapyardBossAssembly(BOT_BODY_ID, [0, 2.2, -7.5]);
      boss.transform.scale = ASSEMBLY_SCALE;
      simScene.assemblies[BOT_BODY_ID] = boss;
      initialPartsMap[BOT_BODY_ID] = { ...boss.parts };
    }

    livePartsRef.current = initialPartsMap;
    setLivePartsByAssembly(initialPartsMap);

    const selfAsm = selfId ? scene.assemblies[selfId] : undefined;
    const selfStats = selfAsm ? analyzeShip(selfAsm.parts) : null;
    const q = selfAsm?.transform.quaternion ?? [0, 0, 0, 1];
    localYawRef.current = 2 * Math.atan2(q[1], q[3]);
    const maxHp = Math.max(80, (selfStats?.totalHp ?? 8) * 10);
    localMaxHpRef.current = maxHp;
    localHpRef.current = maxHp;
    localSalvagedCountRef.current = 0;
    eliminatedSentRef.current = false;
    magnetCooldownRef.current = 0;
    roundElapsedRef.current = 0;
    pendingClaimIdsRef.current.clear();
    botHpRef.current = 120;
    botDamageAccumRef.current = 0;
    boltsRef.current = [];
    setRenderedBolts([]);
    pulseRingsRef.current = [];
    setPulseRings([]);

    void createSimulationRuntime(simScene, {
      groundY: -6.5,
      environmentField: scene.environmentField ?? null,
    }).then((rt) => {
      if (cancelled) {
        rt.dispose();
        return;
      }
      runtimeRef.current?.dispose();
      runtimeRef.current = rt;

      // Seed initial perimeter scrap piles in solo mode (server seeds them in online mode)
      if (isSoloPractice) {
        for (const pickup of createInitialScrapyardSalvage(Date.now())) {
          rt.spawnSalvagePickup(pickup);
        }
        setLiveSalvage(rt.getSalvagePickups());
      }
    });

    return () => {
      cancelled = true;
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
    };
  }, [scene, isSoloPractice, selfId]);

  // Helper to shear an outer non-core part off a live assembly + cascade unsupported parts
  const shearPartFromAssembly = (
    rt: SimulationRuntime,
    assemblyId: string,
    ownerId: string | null,
    cause: "damage" | "impact"
  ) => {
    const partsMap = livePartsRef.current[assemblyId];
    if (!partsMap) return;
    const entries = Object.entries(partsMap);
    const nonCore = entries.filter(
      ([, p]) => !getPartDefinition(p.kind).ship?.isCore
    );
    if (nonCore.length === 0) return;

    // Pick an outer-most non-core part to shear off first
    nonCore.sort((a, b) => {
      const da = Math.hypot(a[1].position[0], a[1].position[1], a[1].position[2]);
      const db = Math.hypot(b[1].position[0], b[1].position[1], b[1].position[2]);
      return db - da;
    });
    const [victimId] = nonCore[0]!;
    const detached = rt.detachPartFromLiveAssembly(assemblyId, victimId, cause);
    if (!detached) return;

    const nextMap = { ...partsMap };
    delete nextMap[victimId];

    // Spawn live salvage pickup for the directly sheared part
    const pickup = rt.spawnSalvageFromDetachment(detached.event, detached.part, {
      sourceAssemblyId: assemblyId,
      ownerId,
      ownerCooldownMs: 1600,
    });
    if (!isLocalMode) {
      onSalvageSpawn(pickup);
    }

    // Check structural topology so any newly unsupported parts also detach & become salvage!
    const topology = buildAssemblyTopology(nextMap);
    const coreId = Object.entries(nextMap).find(
      ([, p]) => getPartDefinition(p.kind).ship?.isCore
    )?.[0];
    if (coreId) {
      const connected = topology.connectedTo(coreId, "ports");
      for (const partId of Object.keys(nextMap)) {
        if (connected.has(partId)) continue;
        const cascaded = rt.detachPartFromLiveAssembly(
          assemblyId,
          partId,
          "loss_of_support"
        );
        delete nextMap[partId];
        if (cascaded) {
          const cascadePickup = rt.spawnSalvageFromDetachment(
            cascaded.event,
            cascaded.part,
            {
              sourceAssemblyId: assemblyId,
              ownerId,
              ownerCooldownMs: 1600,
            }
          );
          if (!isLocalMode) {
            onSalvageSpawn(cascadePickup);
          }
        }
      }
    }

    livePartsRef.current = {
      ...livePartsRef.current,
      [assemblyId]: nextMap,
    };
    setLivePartsByAssembly({ ...livePartsRef.current });
  };

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const rt = runtimeRef.current;
    const now = Date.now();

    // 1. Ingest remote salvage spawns, claims, pulses, and bolts
    if (rt && incomingSalvageSpawnsRef.current.length > 0) {
      const spawns = incomingSalvageSpawnsRef.current.splice(0);
      for (const pickup of spawns) {
        rt.spawnSalvagePickup(pickup);
      }
    }

    if (rt && incomingSalvageClaimsRef.current.length > 0) {
      const claims = incomingSalvageClaimsRef.current.splice(0);
      for (const claim of claims) {
        rt.removeSalvagePickup(claim.salvageId);
        pendingClaimIdsRef.current.delete(claim.salvageId);
        rt.attachPartToLiveAssembly(
          claim.claimerId,
          claim.attachedPartId,
          claim.part,
          claim.socketPosition,
          claim.rotation
        );
        const existing = livePartsRef.current[claim.claimerId] ?? {};
        livePartsRef.current = {
          ...livePartsRef.current,
          [claim.claimerId]: {
            ...existing,
            [claim.attachedPartId]: {
              ...claim.part,
              position: [...claim.socketPosition],
              rotation: [...claim.rotation],
            },
          },
        };
        setLivePartsByAssembly({ ...livePartsRef.current });
        if (claim.claimerId === selfId) {
          localSalvagedCountRef.current += 1;
          const def = getPartDefinition(claim.part.kind);
          onSalvageToast(`+${def.label} snapped onto your rig!`);
          playLaunchSound();
        }
      }
    }

    if (rt && incomingMagnetPulsesRef.current.length > 0) {
      const pulses = incomingMagnetPulsesRef.current.splice(0);
      for (const item of pulses) {
        rt.applyMagnetPulse(
          item.pulse.origin,
          item.pulse.radius,
          item.pulse.strength,
          now,
          item.playerId
        );
        pulseRingsRef.current.push({
          id: `pulse_${item.playerId}_${item.pulse.ts}`,
          origin: [...item.pulse.origin],
          maxRadius: item.pulse.radius,
          age: 0,
          duration: 0.45,
          color: players[item.playerId]?.color ?? "#22D3EE",
        });
      }
    }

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

    if (!rt) return;

    const selfEliminated =
      eliminatedSentRef.current ||
      (selfId !== null && eliminatedIds.includes(selfId));

    // Dynamic shrinking arena ring (14 -> 7.5 over 65s)
    if (phase === "playing") {
      roundElapsedRef.current += dt;
    }
    const shrinkProgress = Math.min(1, roundElapsedRef.current / 65);
    const activeRingRadius = SCRAPYARD_ARENA_RADIUS - shrinkProgress * 6.5;

    // 2. Drive local contraption via real Rapier impulses
    const selfBody = selfId ? rt.bodies.find((b) => b.id === selfId) : undefined;
    const selfParts = selfId ? livePartsRef.current[selfId] : undefined;
    const selfStats = selfParts ? analyzeShip(selfParts) : null;
    let inRangeCount = 0;

    if (phase === "playing" && selfId && selfBody && !selfEliminated) {
      const input = inputRef.current;
      const massProps = rt.getBodyMassProperties(selfId);
      const mass = Math.max(1.5, massProps?.mass ?? selfStats?.totalMass ?? 4);
      const thrust = Math.max(14, (selfStats?.totalThrust ?? 10) * 1.35);
      const turnRate = Math.min(
        4.2,
        Math.max(1.8, (selfStats?.totalTurnTorque ?? 6) * 0.35)
      );

      if (input.left) localYawRef.current += turnRate * dt;
      if (input.right) localYawRef.current -= turnRate * dt;

      // Off-axis stolen thrusters naturally induce yaw drift!
      if (selfStats && Math.abs(selfStats.thrustImbalance) > 0.35 && input.forward) {
        localYawRef.current += selfStats.thrustImbalance * 0.55 * dt;
      }

      const yaw = localYawRef.current;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);

      const driveForce = Math.min(34, thrust * 1.8) * dt;
      if (input.forward) {
        rt.applyBodyImpulse(selfId, [fwdX * driveForce, 0, fwdZ * driveForce]);
      }
      if (input.backward) {
        rt.applyBodyImpulse(selfId, [
          -fwdX * driveForce * 0.6,
          0,
          -fwdZ * driveForce * 0.6,
        ]);
      }

      // Gentle horizontal damping so controls feel crisp and responsive
      if (massProps) {
        const damp = 1.6 * mass * dt;
        rt.applyBodyImpulse(selfId, [
          -massProps.linvel[0] * damp,
          0,
          -massProps.linvel[2] * damp,
        ]);
      }

      // Keep contraption hovering/gliding cleanly over the steel deck; ring-out drops off edge
      const radialDist = Math.hypot(selfBody.position[0], selfBody.position[2]);
      if (radialDist <= activeRingRadius && selfBody.position[1] < 1.35) {
        rt.applyBodyImpulse(selfId, [0, 14.5 * mass * dt, 0]);
      }

      // Passive magnet attraction & 3D open-socket highlight
      const nearbySalvage = rt.applyMagnetAttraction(
        selfId,
        PASSIVE_MAGNET_RADIUS,
        14,
        dt,
        now,
        selfId
      );
      inRangeCount = nearbySalvage.length;

      // Magnet Pulse (manual active burst)
      magnetCooldownRef.current = Math.max(0, magnetCooldownRef.current - dt);
      if (input.magnetPulseRequested) {
        input.magnetPulseRequested = false;
        if (magnetCooldownRef.current <= 0) {
          magnetCooldownRef.current = MAGNET_PULSE_COOLDOWN_SEC;
          const pulseOrigin: Position = [
            selfBody.position[0],
            selfBody.position[1],
            selfBody.position[2],
          ];
          const pulled = rt.applyMagnetPulse(
            pulseOrigin,
            MAGNET_PULSE_RADIUS,
            MAGNET_PULSE_STRENGTH,
            now,
            selfId
          );
          pulseRingsRef.current.push({
            id: `pulse_self_${now}`,
            origin: pulseOrigin,
            maxRadius: MAGNET_PULSE_RADIUS,
            age: 0,
            duration: 0.45,
            color: "#22D3EE",
          });
          if (!isLocalMode) {
            onMagnetPulse({
              origin: pulseOrigin,
              radius: MAGNET_PULSE_RADIUS,
              strength: MAGNET_PULSE_STRENGTH,
              ts: now,
            });
          }
          if (pulled.length > 0) {
            playLaunchSound();
          }
        }
      }

      // Highlight best open socket for closest salvage in range & auto-snap when close enough
      let nextHighlight: OpenSocket | null = null;
      if (nearbySalvage.length > 0 && selfParts) {
        let closest = nearbySalvage[0]!;
        let closestDist = Infinity;
        for (const item of nearbySalvage) {
          const d = Math.hypot(
            item.position[0] - selfBody.position[0],
            item.position[1] - selfBody.position[1],
            item.position[2] - selfBody.position[2]
          );
          if (d < closestDist) {
            closestDist = d;
            closest = item;
          }
        }

        const cosY = Math.cos(-yaw);
        const sinY = Math.sin(-yaw);
        const wx = closest.position[0] - selfBody.position[0];
        const wy = closest.position[1] - selfBody.position[1];
        const wz = closest.position[2] - selfBody.position[2];
        const localApproach: Position = [
          wx * cosY - wz * sinY,
          wy,
          wx * sinY + wz * cosY,
        ];

        const match = findBestSalvageSocket(
          selfParts,
          closest.pickup.part,
          localApproach
        );
        if (match) {
          nextHighlight = match.socket;
          if (
            closestDist <= SNAP_CAPTURE_RADIUS &&
            !pendingClaimIdsRef.current.has(closest.pickup.id)
          ) {
            if (isLocalMode) {
              rt.removeSalvagePickup(closest.pickup.id);
              localAttachSeqRef.current += 1;
              const attachedId = `slv_local_${localAttachSeqRef.current}`;
              const attachedPart: Part = {
                ...closest.pickup.part,
                position: [...match.socket.position],
                rotation: [...match.socket.autoRotation],
              };
              rt.attachPartToLiveAssembly(
                selfId,
                attachedId,
                attachedPart,
                match.socket.position,
                match.socket.autoRotation
              );
              livePartsRef.current = {
                ...livePartsRef.current,
                [selfId]: {
                  ...selfParts,
                  [attachedId]: attachedPart,
                },
              };
              setLivePartsByAssembly({ ...livePartsRef.current });
              localSalvagedCountRef.current += 1;
              onLocalSalvageAttached?.(attachedId, attachedPart);
              const def = getPartDefinition(attachedPart.kind);
              onSalvageToast(`+${def.label} snapped onto your rig!`);
              playLaunchSound();
            } else {
              pendingClaimIdsRef.current.add(closest.pickup.id);
              onSalvageClaim(
                closest.pickup.id,
                match.socket.position,
                match.socket.autoRotation
              );
            }
          }
        }
      }
      setHighlightedSocket(nextHighlight);

      // Fire blaster bolts
      fireCooldownRef.current = Math.max(0, fireCooldownRef.current - dt);
      const firepower = Math.max(1, selfStats?.totalFirepower ?? 1);
      const fireInterval = Math.max(0.2, 0.5 - firepower * 0.06);
      if (input.fire && fireCooldownRef.current <= 0) {
        fireCooldownRef.current = fireInterval;
        const origin: Position = [
          selfBody.position[0] + fwdX * 1.4,
          selfBody.position[1] + 0.15,
          selfBody.position[2] + fwdZ * 1.4,
        ];
        const bolt: BoltEvent = {
          id: `${selfId}_${now}_${Math.random().toString(36).slice(2, 5)}`,
          origin,
          direction: [fwdX, 0, fwdZ],
          color: players[selfId]?.color ?? "#FACC15",
          ts: now,
        };
        boltsRef.current.push({
          id: bolt.id,
          ownerId: selfId,
          pos: [...origin],
          dir: [fwdX, 0, fwdZ],
          color: bolt.color,
          ttl: 2.0,
        });
        if (!isLocalMode) onFireBolt(bolt);
        playLaunchSound();
      }

      // Check elimination (ring-out fall or 0 HP)
      if (selfBody.position[1] < -4.5 || localHpRef.current <= 0) {
        eliminatedSentRef.current = true;
        playEraseSound();
        onEliminated();
      }

      // Broadcast 20Hz pose
      const perfNow = performance.now();
      if (perfNow - lastPoseBroadcastRef.current >= 50) {
        lastPoseBroadcastRef.current = perfNow;
        onLocalPose({
          position: [...selfBody.position],
          velocity: massProps ? [...massProps.linvel] : [0, 0, 0],
          yaw: localYawRef.current,
          grounded: radialDist <= activeRingRadius,
          ts: now,
        });
      }

      // Smooth chase camera
      const desiredCamX = selfBody.position[0] - fwdX * 13.5;
      const desiredCamZ = selfBody.position[2] - fwdZ * 13.5;
      camera.position.lerp(
        new THREE.Vector3(desiredCamX, 11.5, desiredCamZ),
        Math.min(1, dt * 4.5)
      );
      camera.lookAt(selfBody.position[0], 1.5, selfBody.position[2]);
    } else if (highlightedSocket !== null) {
      setHighlightedSocket(null);
    }

    // 3. Step solo AI Scrap Boss / Rival Bot
    const botBody = isSoloPractice
      ? rt.bodies.find((b) => b.id === BOT_BODY_ID)
      : undefined;
    if (phase === "playing" && botBody && botHpRef.current > 0 && selfBody) {
      const dx = selfBody.position[0] - botBody.position[0];
      const dz = selfBody.position[2] - botBody.position[2];
      const dist = Math.hypot(dx, dz) || 1;
      const massProps = rt.getBodyMassProperties(BOT_BODY_ID);
      const botMass = Math.max(2, massProps?.mass ?? 6);
      const pull = dist > 6.5 ? 1 : -0.35;
      const nx = dx / dist;
      const nz = dz / dist;
      rt.applyBodyImpulse(BOT_BODY_ID, [
        (nx * pull * 8 - nz * 5.5) * botMass * 0.28 * dt,
        0,
        (nz * pull * 8 + nx * 5.5) * botMass * 0.28 * dt,
      ]);
      const botRadial = Math.hypot(botBody.position[0], botBody.position[2]);
      if (botRadial <= activeRingRadius && botBody.position[1] < 1.4) {
        rt.applyBodyImpulse(BOT_BODY_ID, [0, 14.5 * botMass * dt, 0]);
      }
      if (botBody.position[1] < -4.5) {
        botHpRef.current = 0;
        onSalvageToast("Scrap Titan knocked off the deck!");
        playEraseSound();
      }

      botFireTimerRef.current -= dt;
      if (botFireTimerRef.current <= 0) {
        botFireTimerRef.current = 1.35;
        boltsRef.current.push({
          id: `bot_${now}`,
          ownerId: BOT_BODY_ID,
          pos: [
            botBody.position[0] + nx * 1.6,
            botBody.position[1] + 0.2,
            botBody.position[2] + nz * 1.6,
          ],
          dir: [nx, 0, nz],
          color: "#F43F5E",
          ttl: 2.0,
        });
      }
    }

    // 4. Step Rapier physics world
    rt.step(dt);

    // 5. Step bolts & shear parts on hits!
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

      // Hit on local player
      if (
        phase === "playing" &&
        selfId &&
        selfBody &&
        bolt.ownerId !== selfId &&
        !selfEliminated
      ) {
        const hitDist = Math.hypot(
          bolt.pos[0] - selfBody.position[0],
          bolt.pos[2] - selfBody.position[2]
        );
        if (hitDist < 1.65) {
          localHpRef.current = Math.max(0, localHpRef.current - 12);
          rt.applyBodyImpulse(selfId, [bolt.dir[0] * 14, 2.5, bolt.dir[2] * 14]);
          // Shear a part off on heavy hit!
          shearPartFromAssembly(rt, selfId, selfId, "damage");
          playEraseSound();
          boltsChanged = true;
          continue;
        }
      }

      // Hit on solo AI Boss/Bot — chips off high-tier salvage!
      if (
        phase === "playing" &&
        botBody &&
        bolt.ownerId !== BOT_BODY_ID &&
        botHpRef.current > 0
      ) {
        const hitDist = Math.hypot(
          bolt.pos[0] - botBody.position[0],
          bolt.pos[2] - botBody.position[2]
        );
        if (hitDist < 1.95) {
          botHpRef.current = Math.max(0, botHpRef.current - 14);
          botDamageAccumRef.current += 14;
          rt.applyBodyImpulse(BOT_BODY_ID, [
            bolt.dir[0] * 16,
            2.2,
            bolt.dir[2] * 16,
          ]);
          if (botDamageAccumRef.current >= 14) {
            botDamageAccumRef.current = 0;
            shearPartFromAssembly(rt, BOT_BODY_ID, BOT_BODY_ID, "damage");
          }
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

    // 6. Advance expanding Magnet Pulse rings
    if (pulseRingsRef.current.length > 0) {
      const nextRings: PulseRingFx[] = [];
      for (const ring of pulseRingsRef.current) {
        ring.age += dt;
        if (ring.age < ring.duration) {
          nextRings.push(ring);
        }
      }
      pulseRingsRef.current = nextRings;
      setPulseRings([...nextRings]);
    }

    // 7. Sync 3D mesh transforms from Rapier bodies & remote poses
    for (const [id, group] of shipGroupRefs.current.entries()) {
      if (id === selfId && selfBody) {
        group.position.set(
          selfBody.position[0],
          selfBody.position[1],
          selfBody.position[2]
        );
        group.rotation.set(0, localYawRef.current, 0);
      } else if (id === BOT_BODY_ID && botBody) {
        group.position.set(
          botBody.position[0],
          botBody.position[1],
          botBody.position[2]
        );
        group.quaternion.set(
          botBody.quaternion[0],
          botBody.quaternion[1],
          botBody.quaternion[2],
          botBody.quaternion[3]
        );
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

    // 8. Refresh rendered live salvage poses & HUD (~10Hz)
    const perfNow = performance.now();
    if (perfNow - lastHudSyncRef.current >= 100) {
      lastHudSyncRef.current = perfNow;
      setLiveSalvage(rt.getSalvagePickups());
      const massProps = selfId ? rt.getBodyMassProperties(selfId) : null;
      const botPartsCount = livePartsRef.current[BOT_BODY_ID]
        ? Object.keys(livePartsRef.current[BOT_BODY_ID]!).length
        : null;
      onHudUpdate({
        hp: Math.round(localHpRef.current),
        maxHp: localMaxHpRef.current,
        eliminated: selfEliminated,
        partCount: selfParts ? Object.keys(selfParts).length : 0,
        salvagedCount: localSalvagedCountRef.current,
        mass: Math.round((massProps?.mass ?? selfStats?.totalMass ?? 0) * 10) / 10,
        magnetCooldownRatio:
          magnetCooldownRef.current / MAGNET_PULSE_COOLDOWN_SEC,
        salvageInRange: inRangeCount,
        botHp: isSoloPractice ? Math.round(botHpRef.current) : null,
        botPartsRemaining: isSoloPractice ? botPartsCount : null,
        activeRingRadius: Math.round(activeRingRadius * 10) / 10,
      });
    }
  });

  const nowMs = Date.now();
  const assemblies = Object.values(scene.assemblies);
  const shrinkProgress = Math.min(1, roundElapsedRef.current / 65);
  const currentRingRadius = SCRAPYARD_ARENA_RADIUS - shrinkProgress * 6.5;

  return (
    <>
      <ambientLight intensity={Math.PI * 0.45} />
      <directionalLight
        castShadow
        position={[14, 28, 12]}
        intensity={Math.PI * 0.95}
      />
      <pointLight position={[0, 10, 0]} intensity={Math.PI * 0.55} color="#22D3EE" />

      {/* Arena Deck & Bumpers */}
      <CubesRenderer data={arenaParts} />

      {/* Shrinking Ring-Out Danger Halo */}
      <mesh position={[0, 0.56, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry
          args={[currentRingRadius - 0.25, currentRingRadius + 0.15, 48]}
        />
        <meshBasicMaterial
          color="#F59E0B"
          transparent
          opacity={0.68}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Player Contraptions */}
      {assemblies.map((assembly) => {
        if (eliminatedIds.includes(assembly.id)) return null;
        const owner = players[assembly.id];
        const currentParts =
          livePartsByAssembly[assembly.id] ?? assembly.parts;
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
            <ContraptionMesh
              parts={currentParts}
              accentColor={owner?.color ?? "#38BDF8"}
              highlightedSocket={
                assembly.id === selfId ? highlightedSocket : null
              }
            />
          </group>
        );
      })}

      {/* Solo Practice AI Scrap Titan Boss */}
      {isSoloPractice &&
        botHpRef.current > 0 &&
        livePartsByAssembly[BOT_BODY_ID] && (
          <group
            ref={(el) => {
              if (el) shipGroupRefs.current.set(BOT_BODY_ID, el);
              else shipGroupRefs.current.delete(BOT_BODY_ID);
            }}
            position={[0, 2.2, -7.5]}
          >
            <ContraptionMesh
              parts={livePartsByAssembly[BOT_BODY_ID]!}
              accentColor="#EF4444"
            />
          </group>
        )}

      {/* Live Tumbling Salvage Pickups */}
      {liveSalvage.map((body) => (
        <SalvagePickupMesh
          key={body.pickup.id}
          body={body}
          isOnOwnerCooldown={
            Boolean(selfId) &&
            body.pickup.ownerId === selfId &&
            nowMs < body.pickup.ownerPickupCooldownUntil
          }
        />
      ))}

      {/* Expanding Magnet Pulse Shockwave Rings */}
      {pulseRings.map((ring) => {
        const progress = Math.min(1, ring.age / ring.duration);
        const radius = Math.max(0.5, progress * ring.maxRadius);
        return (
          <mesh
            key={ring.id}
            position={[ring.origin[0], Math.max(0.7, ring.origin[1]), ring.origin[2]]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <ringGeometry args={[radius - 0.3, radius, 32]} />
            <meshBasicMaterial
              color={ring.color}
              transparent
              opacity={(1 - progress) * 0.85}
              side={THREE.DoubleSide}
            />
          </mesh>
        );
      })}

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

export default function ScrapyardArenaCanvas(
  props: ScrapyardArenaCanvasProps
) {
  return (
    <BlocksViewport
      visualStyle="studio"
      lighting="custom"
      background="#0A0D14"
      fog={["#0A0D14", 35, 95]}
      dpr={[1, 2]}
      camera={{ fov: 50, position: [0, 16, 22] }}
      className="h-full w-full"
    >
      <ScrapyardSimulationContent {...props} />
    </BlocksViewport>
  );
}
