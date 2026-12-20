import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  getPartDefinition,
  rotateVectorByQuarterTurn,
  WIRE_MODE_COLORS,
  type Position,
  type QuarterTurn,
  type Wire,
} from "@blocks/core";
import { useSharedState } from "@/stores/editor/useStore";

const WIRE_KIND_COLORS: Record<string, string> = {
  signal: "#06B6D4",
  power: "#EF4444",
  mechanical: "#F59E0B",
};

const resolveWireEndpoint = (
  part: {
    readonly position: readonly [number, number, number];
    readonly kind: string;
    readonly rotation: readonly [number, number, number];
  },
  portId?: string
): Position => {
  if (portId) {
    const def = getPartDefinition(part.kind);
    const port = def.ports?.find((p) => p.id === portId);
    if (port?.offset) {
      const rot = rotateVectorByQuarterTurn(
        port.offset,
        part.rotation as QuarterTurn
      );
      return [
        part.position[0] + rot[0],
        part.position[1] + rot[1],
        part.position[2] + rot[2],
      ];
    }
  }
  return [part.position[0], part.position[1] + 0.15, part.position[2]];
};

interface WireArcProps {
  wire: Wire;
  from: Position;
  to: Position;
  active: boolean;
  live?: boolean;
}

const PULSE_OFFSETS = [0, 0.33, 0.66] as const;

const WireArc = ({ wire, from, to, active, live = false }: WireArcProps) => {
  const pulseRefs = useRef<Array<THREE.Mesh | null>>([]);
  const pulseT = useRef(Math.random());

  const { curve, geometry } = useMemo(() => {
    const start = new THREE.Vector3(from[0], from[1], from[2]);
    const end = new THREE.Vector3(to[0], to[1], to[2]);
    const dist = start.distanceTo(end);
    const mid = start
      .clone()
      .add(end)
      .multiplyScalar(0.5)
      .add(new THREE.Vector3(0, Math.min(2.6, 0.45 + dist * 0.22), 0));
    const bezier = new THREE.QuadraticBezierCurve3(start, mid, end);
    const radius = active ? 0.068 : 0.045;
    const geo = new THREE.TubeGeometry(bezier, 24, radius, 8, false);
    return { curve: bezier, geometry: geo };
  }, [from, to, active]);

  useFrame((_, delta) => {
    const baseSpeed = wire.condition?.mode === "pulse" ? 2.4 : 1.75;
    pulseT.current = (pulseT.current + delta * baseSpeed) % 1;
    for (let i = 0; i < PULSE_OFFSETS.length; i++) {
      const bead = pulseRefs.current[i];
      if (!bead) continue;
      if (!active) {
        bead.visible = false;
        continue;
      }
      bead.visible = true;
      const t = (pulseT.current + PULSE_OFFSETS[i]!) % 1;
      bead.position.copy(curve.getPoint(t));
    }
  });

  const modeColor = wire.condition?.mode
    ? WIRE_MODE_COLORS[wire.condition.mode]
    : undefined;
  const baseColor =
    modeColor ??
    wire.color ??
    WIRE_KIND_COLORS[wire.kind ?? "signal"] ??
    "#06B6D4";

  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial
          color={active ? "#ffffff" : baseColor}
          emissive={baseColor}
          emissiveIntensity={active ? 2.2 : live ? 0.55 : 0.65}
          roughness={0.2}
          metalness={0.1}
          transparent
          opacity={active ? 0.98 : 0.82}
        />
      </mesh>
      <mesh position={[from[0], from[1], from[2]]}>
        <sphereGeometry args={[0.11, 10, 10]} />
        <meshStandardMaterial
          color={baseColor}
          emissive={baseColor}
          emissiveIntensity={active ? 2.4 : live ? 0.55 : 0.8}
        />
      </mesh>
      <mesh position={[to[0], to[1], to[2]]}>
        <sphereGeometry args={[0.11, 10, 10]} />
        <meshStandardMaterial
          color={baseColor}
          emissive={baseColor}
          emissiveIntensity={active ? 2.4 : live ? 0.55 : 0.8}
        />
      </mesh>
      {PULSE_OFFSETS.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            pulseRefs.current[i] = el;
          }}
          visible={false}
        >
          <sphereGeometry args={[i === 0 ? 0.14 : 0.1, 12, 12]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      ))}
    </group>
  );
};

interface WiresProps {
  activeSignals?: ReadonlySet<string>;
  activeWires?: ReadonlySet<string>;
}

/**
 * Renders glowing 3D curved signal wires between connected parts in both Edit and Play modes.
 */
export default function Wires({ activeSignals, activeWires }: WiresProps) {
  const { parts, assemblies, wires, layers } = useSharedState();

  const resolveScenePart = (id: string) => {
    const direct = parts[id];
    if (direct) return direct;
    for (const assembly of Object.values(assemblies)) {
      const asmPart = assembly.parts[id];
      if (asmPart) {
        return {
          ...asmPart,
          position: [
            asmPart.position[0] + assembly.transform.position[0],
            asmPart.position[1] + assembly.transform.position[1],
            asmPart.position[2] + assembly.transform.position[2],
          ] as const,
        };
      }
    }
    return undefined;
  };

  const live = activeSignals !== undefined || activeWires !== undefined;

  return (
    <group name="signal_wires">
      {Object.values(wires ?? {}).map((wire) => {
        const fromPart = resolveScenePart(wire.fromPartId);
        const toPart = resolveScenePart(wire.toPartId);
        if (!fromPart || !toPart) return null;
        if (
          !layers[fromPart.layer]?.visible ||
          !layers[toPart.layer]?.visible
        ) {
          return null;
        }
        const isActive = activeWires
          ? activeWires.has(wire.id)
          : Boolean(activeSignals?.has(wire.fromPartId));
        return (
          <WireArc
            key={wire.id}
            wire={wire}
            from={resolveWireEndpoint(fromPart, wire.fromPort)}
            to={resolveWireEndpoint(toPart, wire.toPort)}
            active={isActive}
            live={live}
          />
        );
      })}
    </group>
  );
}
