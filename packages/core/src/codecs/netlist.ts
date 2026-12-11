import { z } from "zod";
import { MaterialIdSchema } from "../materials";
import { QuarterTurnSchema } from "../parts";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  PositionSchema,
  Scale3Schema,
  WireKindSchema,
  WORLD_PRESETS,
  type SceneState,
  type Wire,
} from "../schema";

export const NetlistComponentSchema = z.object({
  /** Schematic reference designator (e.g. "SW1", "U1", "CLK1", "LED1") */
  ref: z.string().min(1),
  kind: z.string().min(1),
  position: PositionSchema.optional(),
  rotation: QuarterTurnSchema.optional(),
  scale: Scale3Schema.optional(),
  color: z.string().optional(),
  material: MaterialIdSchema.optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});
export type NetlistComponent = z.infer<typeof NetlistComponentSchema>;

export const NetlistNetSchema = z.object({
  name: z.string().optional(),
  /** Source endpoint in "REF" or "REF.portId" format (e.g. "U1.out") */
  from: z.string().min(1),
  /** Destination endpoints in "REF" or "REF.portId" format (e.g. ["LED1.in"]) */
  to: z.array(z.string().min(1)).min(1),
  kind: WireKindSchema.optional(),
  color: z.string().optional(),
});
export type NetlistNet = z.infer<typeof NetlistNetSchema>;

export const CircuitNetlistSchema = z.object({
  format: z.literal("blocks-netlist"),
  version: z.literal(1),
  name: z.string().optional(),
  components: z.array(NetlistComponentSchema),
  nets: z.array(NetlistNetSchema),
});
export type CircuitNetlist = z.infer<typeof CircuitNetlistSchema>;

const DEFAULT_CIRCUIT_COLORS: Record<string, string> = {
  switch: "#06B6D4",
  pressure_plate: "#EC4899",
  clock: "#8B5CF6",
  and_gate: "#3B82F6",
  or_gate: "#10B981",
  not_gate: "#F59E0B",
  xor_gate: "#6366F1",
  delay: "#14B8A6",
  lamp: "#FACC15",
  piston: "#F97316",
  launcher: "#F97316",
  spawner: "#F59E0B",
};

const parseEndpoint = (endpoint: string): { ref: string; port?: string } => {
  const dot = endpoint.indexOf(".");
  if (dot === -1) return { ref: endpoint.trim() };
  return {
    ref: endpoint.slice(0, dot).trim(),
    port: endpoint.slice(dot + 1).trim() || undefined,
  };
};

/**
 * Imports a JSON CircuitNetlist into a v3 Blocks SceneState.
 * Components without explicit positions are automatically laid out on a neat breadboard grid.
 */
export const importNetlistToScene = (
  input: string | CircuitNetlist,
  options: { layer?: string } = {}
): SceneState => {
  const raw = typeof input === "string" ? (JSON.parse(input) as unknown) : input;
  const netlist = CircuitNetlistSchema.parse(raw);
  const layer = options.layer ?? DEFAULT_LAYER_ID;

  const state = createDefaultSceneState(WORLD_PRESETS.workshop.bounds, "lab");
  const refToPartId = new Map<string, string>();

  const cols = Math.max(1, Math.ceil(Math.sqrt(netlist.components.length)));
  const spacing = 2;

  netlist.components.forEach((comp, idx) => {
    const id = `net_part_${idx + 1}`;
    refToPartId.set(comp.ref, id);

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const autoX = (col - Math.floor(cols / 2)) * spacing;
    const autoZ = (row - Math.floor(cols / 2)) * spacing;

    state.parts[id] = createDefaultPart({
      position: comp.position ?? [autoX, 0, autoZ],
      color: comp.color ?? DEFAULT_CIRCUIT_COLORS[comp.kind] ?? "#38BDF8",
      layer,
      kind: comp.kind,
      material:
        comp.material ??
        (comp.kind === "lamp" || comp.kind === "pressure_plate"
          ? "emissive"
          : "glossy"),
      rotation: comp.rotation,
      scale: comp.scale,
      label: comp.ref,
      props: comp.props,
    });
  });

  state.wires = {};
  let wireIdx = 0;

  for (const net of netlist.nets) {
    const src = parseEndpoint(net.from);
    const fromPartId = refToPartId.get(src.ref);
    if (!fromPartId) continue;

    for (const targetStr of net.to) {
      const dst = parseEndpoint(targetStr);
      const toPartId = refToPartId.get(dst.ref);
      if (!toPartId || toPartId === fromPartId) continue;

      const wireId = `net_wire_${++wireIdx}`;
      const wire: Wire = {
        id: wireId,
        fromPartId,
        toPartId,
        ...(src.port ? { fromPort: src.port } : {}),
        ...(dst.port ? { toPort: dst.port } : {}),
        kind: net.kind ?? "signal",
        ...(net.name ? { label: net.name } : {}),
        ...(net.color ? { color: net.color } : {}),
      };
      state.wires[wireId] = wire;
    }
  }

  return state;
};

/**
 * Exports a Blocks SceneState into a clean, human- & AI-readable JSON CircuitNetlist.
 */
export const exportSceneToNetlist = (
  state: SceneState,
  name?: string
): CircuitNetlist => {
  const partIdToRef = new Map<string, string>();
  const usedRefs = new Set<string>();
  const components: NetlistComponent[] = [];

  let counter = 0;
  for (const [partId, part] of Object.entries(state.parts)) {
    let ref = part.label?.trim() || `P${++counter}`;
    while (usedRefs.has(ref)) {
      ref = `${ref}_${++counter}`;
    }
    usedRefs.add(ref);
    partIdToRef.set(partId, ref);

    components.push({
      ref,
      kind: part.kind,
      position: [...part.position],
      rotation: [...part.rotation],
      ...(part.scale ? { scale: [...part.scale] } : {}),
      color: part.color,
      material: part.material,
      ...(part.props && Object.keys(part.props).length > 0
        ? { props: { ...part.props } }
        : {}),
    });
  }

  // Group wires sharing the same (from, kind, label) into clean fan-out nets
  const netGroups = new Map<string, NetlistNet>();
  for (const wire of Object.values(state.wires ?? {})) {
    const fromRef = partIdToRef.get(wire.fromPartId);
    const toRef = partIdToRef.get(wire.toPartId);
    if (!fromRef || !toRef) continue;

    const fromEndpoint = wire.fromPort ? `${fromRef}.${wire.fromPort}` : fromRef;
    const toEndpoint = wire.toPort ? `${toRef}.${wire.toPort}` : toRef;
    const groupKey = `${fromEndpoint}|${wire.kind ?? "signal"}|${wire.label ?? ""}|${wire.color ?? ""}`;

    const existing = netGroups.get(groupKey);
    if (existing) {
      if (!existing.to.includes(toEndpoint)) {
        existing.to.push(toEndpoint);
      }
    } else {
      netGroups.set(groupKey, {
        ...(wire.label ? { name: wire.label } : {}),
        from: fromEndpoint,
        to: [toEndpoint],
        kind: wire.kind ?? "signal",
        ...(wire.color ? { color: wire.color } : {}),
      });
    }
  }

  return {
    format: "blocks-netlist",
    version: 1,
    ...(name ? { name } : {}),
    components,
    nets: Array.from(netGroups.values()),
  };
};
