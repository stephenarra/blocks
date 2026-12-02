import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  WIRE_MODE_COLORS,
  type DailyGauntletChallenge,
  type Position,
  type Wire,
} from "@blocks/core";
import { CubesRenderer, type CubeRenderItem } from "@/components/editor/Cubes";
import EnvironmentFieldVisuals from "@/components/editor/EnvironmentFieldVisuals";
import SensorVolumes, { type SensorVisualEntry } from "@/components/editor/SensorVolumes";
import {
  createGauntletSimulation,
  type GauntletFighterInput,
  type GauntletSimSnapshot,
  type GauntletSimulation,
} from "@/simulation/gauntletSim";

const FighterWireArc = ({
  wire,
  from,
  to,
  active,
}: {
  wire: Wire;
  from: Position;
  to: Position;
  active: boolean;
}) => {
  const pulseRef = useRef<THREE.Mesh>(null);
  const tRef = useRef(Math.random());

  const { curve, geometry } = useMemo(() => {
    const start = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const mid = start
      .clone()
      .add(end)
      .multiplyScalar(0.5)
      .add(new THREE.Vector3(0, 0.55, 0));
    const bezier = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geo = new THREE.TubeGeometry(bezier, 16, active ? 0.055 : 0.035, 6, false);
    return { curve: bezier, geometry: geo };
  }, [from, to, active]);

  useFrame((_, delta) => {
    if (!pulseRef.current) return;
    if (!active) {
      pulseRef.current.visible = false;
      return;
    }
    pulseRef.current.visible = true;
    tRef.current = (tRef.current + delta * 2.2) % 1;
    pulseRef.current.position.copy(curve.getPoint(tRef.current));
  });

  const color =
    (wire.condition?.mode ? WIRE_MODE_COLORS[wire.condition.mode] : undefined) ??
    wire.color ??
    "#06B6D4";

  return (
    <group>
      <mesh geometry={geometry} raycast={() => null}>
        <meshStandardMaterial
          color={active ? "#ffffff" : color}
          emissive={color}
          emissiveIntensity={active ? 2.2 : 0.6}
          transparent
          opacity={active ? 0.96 : 0.72}
        />
      </mesh>
      <mesh ref={pulseRef} visible={false} raycast={() => null}>
        <sphereGeometry args={[0.11, 10, 10]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </group>
  );
};

const FighterRig = ({
  fighter,
  groupRef,
  activeSignals,
  activeWires,
  teamColor,
}: {
  fighter: GauntletFighterInput;
  groupRef: React.RefObject<THREE.Group | null>;
  activeSignals: ReadonlySet<string>;
  activeWires: ReadonlySet<string>;
  teamColor: string;
}) => {
  const items = useMemo<CubeRenderItem[]>(
    () =>
      Object.entries(fighter.assembly.parts).map(([id, part]) => ({
        id,
        position: part.position,
        color: part.color,
        material: activeSignals.has(id) ? "emissive" : part.material,
        kind: part.kind,
        rotation: part.rotation,
        scale: part.scale,
        studs: part.studs,
      })),
    [fighter.assembly.parts, activeSignals]
  );

  const sensorEntries = useMemo<SensorVisualEntry[]>(
    () =>
      Object.entries(fighter.assembly.parts).map(([id, part]) => ({
        id,
        part,
      })),
    [fighter.assembly.parts]
  );

  const wireList = useMemo(() => Object.values(fighter.wires ?? {}), [fighter.wires]);

  return (
    <group ref={groupRef}>
      {/* Team ring under contraption for instant Blue vs Red readability */}
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[1.65, 1.9, 28]} />
        <meshBasicMaterial color={teamColor} transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>
      <CubesRenderer data={items} />
      <SensorVolumes sensors={sensorEntries} activeSignals={activeSignals} playMode />
      {wireList.map((wire) => {
        const from = fighter.assembly.parts[wire.fromPartId];
        const to = fighter.assembly.parts[wire.toPartId];
        if (!from || !to) return null;
        return (
          <FighterWireArc
            key={wire.id}
            wire={wire}
            from={from.position}
            to={to.position}
            active={activeWires.has(wire.id)}
          />
        );
      })}
    </group>
  );
};

const GauntletArenaFloor = ({
  challenge,
  deckRef,
  boulderRef,
}: {
  challenge: DailyGauntletChallenge;
  deckRef: React.RefObject<THREE.Group | null>;
  boulderRef: React.RefObject<THREE.Mesh | null>;
}) => {
  const [dhx, dhy, dhz] = challenge.arena.deckHalfExtents;

  if (challenge.arenaId === "sumo_ring") {
    const r = challenge.arena.ringRadius ?? 9;
    return (
      <group>
        <mesh position={[0, -0.5, 0]} receiveShadow>
          <cylinderGeometry args={[r, r + 0.4, 1, 48]} />
          <meshStandardMaterial color="#1E293B" roughness={0.65} metalness={0.15} />
        </mesh>
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[r - 0.55, r - 0.1, 48]} />
          <meshBasicMaterial color="#F43F5E" />
        </mesh>
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.1, 2.35, 36]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.55} />
        </mesh>
      </group>
    );
  }

  if (challenge.arenaId === "tilting_deck") {
    return (
      <group>
        {/* Central fulcrum */}
        <mesh position={[0, -1.6, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.7, 0.7, dhx * 2.1, 16]} />
          <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.4} />
        </mesh>
        <group ref={deckRef} position={[0, -0.4, 0]}>
          <mesh receiveShadow castShadow>
            <boxGeometry args={[dhx * 2, dhy * 2, dhz * 2]} />
            <meshStandardMaterial color="#1E293B" roughness={0.55} metalness={0.2} />
          </mesh>
          <mesh position={[0, dhy + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[dhx * 2, 0.35]} />
            <meshBasicMaterial color="#FACC15" />
          </mesh>
        </group>
      </group>
    );
  }

  // boulder_shove
  return (
    <group>
      <mesh position={[0, -0.5, 0]} receiveShadow>
        <boxGeometry args={[dhx * 2, dhy * 2, dhz * 2]} />
        <meshStandardMaterial color="#1E293B" roughness={0.65} metalness={0.15} />
      </mesh>
      {/* Opponent endzone (-Z, Blue goal) */}
      <mesh position={[0, 0.02, -dhz + 1.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[dhx * 1.92, 2.4]} />
        <meshBasicMaterial color="#38BDF8" transparent opacity={0.35} />
      </mesh>
      {/* Challenger endzone (+Z, Red goal) */}
      <mesh position={[0, 0.02, dhz - 1.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[dhx * 1.92, 2.4]} />
        <meshBasicMaterial color="#F43F5E" transparent opacity={0.35} />
      </mesh>
      {/* Heavy dynamic center boulder */}
      <mesh ref={boulderRef} position={[0, 1.5, 0]} castShadow receiveShadow>
        <dodecahedronGeometry args={[1.35, 1]} />
        <meshStandardMaterial color="#F59E0B" roughness={0.45} metalness={0.25} />
      </mesh>
    </group>
  );
};

interface GauntletStageProps {
  challenge: DailyGauntletChallenge;
  challenger: GauntletFighterInput;
  opponent: GauntletFighterInput;
  running: boolean;
  slowMo: boolean;
  runNonce: number;
  onSnapshot?: (snap: GauntletSimSnapshot) => void;
}

const GauntletStage = ({
  challenge,
  challenger,
  opponent,
  running,
  slowMo,
  runNonce,
  onSnapshot,
}: GauntletStageProps) => {
  const simRef = useRef<GauntletSimulation | null>(null);
  const challengerGroupRef = useRef<THREE.Group>(null);
  const opponentGroupRef = useRef<THREE.Group>(null);
  const boulderRef = useRef<THREE.Mesh>(null);
  const deckRef = useRef<THREE.Group>(null);
  const lastReportRef = useRef(0);

  const [cSignals, setCSignals] = useState<ReadonlySet<string>>(() => new Set());
  const [oSignals, setOSignals] = useState<ReadonlySet<string>>(() => new Set());
  const [cWires, setCWires] = useState<ReadonlySet<string>>(() => new Set());
  const [oWires, setOWires] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    let cancelled = false;
    let active: GauntletSimulation | null = null;
    void createGauntletSimulation(challenge, challenger, opponent).then((sim) => {
      if (cancelled) {
        sim.dispose();
        return;
      }
      active = sim;
      simRef.current = sim;
      const snap = sim.snapshot;
      if (challengerGroupRef.current) {
        challengerGroupRef.current.position.set(...snap.challengerPose.position);
        challengerGroupRef.current.quaternion.set(...snap.challengerPose.quaternion);
      }
      if (opponentGroupRef.current) {
        opponentGroupRef.current.position.set(...snap.opponentPose.position);
        opponentGroupRef.current.quaternion.set(...snap.opponentPose.quaternion);
      }
      onSnapshot?.(snap);
    });

    return () => {
      cancelled = true;
      simRef.current = null;
      active?.dispose();
    };
  }, [challenge, challenger, opponent, runNonce, onSnapshot]);

  useFrame((_, delta) => {
    const sim = simRef.current;
    if (!sim || !running) return;

    const snap = sim.step(delta, slowMo ? 0.35 : 1.0);

    if (challengerGroupRef.current) {
      challengerGroupRef.current.position.set(...snap.challengerPose.position);
      challengerGroupRef.current.quaternion.set(...snap.challengerPose.quaternion);
    }
    if (opponentGroupRef.current) {
      opponentGroupRef.current.position.set(...snap.opponentPose.position);
      opponentGroupRef.current.quaternion.set(...snap.opponentPose.quaternion);
    }
    if (boulderRef.current && snap.boulderPose) {
      boulderRef.current.position.set(...snap.boulderPose.position);
      boulderRef.current.quaternion.set(...snap.boulderPose.quaternion);
    }
    if (deckRef.current && snap.deckPose) {
      deckRef.current.position.set(...snap.deckPose.position);
      deckRef.current.quaternion.set(...snap.deckPose.quaternion);
    }

    const now = performance.now();
    if (now - lastReportRef.current >= 60 || snap.status !== "fighting") {
      lastReportRef.current = now;
      setCSignals(new Set(snap.challengerSignals));
      setOSignals(new Set(snap.opponentSignals));
      setCWires(new Set(snap.challengerActiveWires));
      setOWires(new Set(snap.opponentActiveWires));
      onSnapshot?.(snap);
    }
  });

  return (
    <>
      <color attach="background" args={["#020617"]} />
      <fog attach="fog" args={["#020617", 28, 70]} />
      <hemisphereLight args={["#BAE6FD", "#0F172A", 1.1]} />
      <directionalLight
        castShadow
        intensity={1.7}
        position={[14, 22, 12]}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight color="#38BDF8" intensity={0.6} position={[-16, 12, -14]} />

      <GauntletArenaFloor
        challenge={challenge}
        deckRef={deckRef}
        boulderRef={boulderRef}
      />
      <EnvironmentFieldVisuals field={challenge.environmentField} />

      <FighterRig
        fighter={challenger}
        groupRef={challengerGroupRef}
        activeSignals={cSignals}
        activeWires={cWires}
        teamColor="#38BDF8"
      />
      <FighterRig
        fighter={opponent}
        groupRef={opponentGroupRef}
        activeSignals={oSignals}
        activeWires={oWires}
        teamColor="#F43F5E"
      />

      <OrbitControls
        makeDefault
        target={[0, 1, 0]}
        minDistance={6}
        maxDistance={38}
        maxPolarAngle={Math.PI / 2.05}
      />
    </>
  );
};

export interface GauntletCanvasProps {
  challenge: DailyGauntletChallenge;
  challenger: GauntletFighterInput;
  opponent: GauntletFighterInput;
  running: boolean;
  slowMo: boolean;
  runNonce: number;
  onSnapshot?: (snap: GauntletSimSnapshot) => void;
}

export default function GauntletCanvas(props: GauntletCanvasProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      className="h-full w-full touch-none select-none"
      camera={{ fov: 44, position: [14, 11, 14], near: 0.2, far: 160 }}
    >
      <GauntletStage {...props} />
    </Canvas>
  );
}
