/**
 * Map-level scalar fields for the 24x24 settlement grid.
 * Warmth, traffic (desire paths), fertility, and Pale Mist density.
 */

import { getMistIntensityAt, type VillageMistState, type VillageWarmthSource } from "../sim/mist";
import { clamp01, type MacroBuilding, type MacroFields, type MacroSeason } from "./types";

export function createMacroFields(size: number): MacroFields {
  const count = size * size;
  const fertility = new Float32Array(count);
  fertility.fill(0.65);
  return {
    size,
    warmth: new Float32Array(count),
    traffic: new Float32Array(count),
    fertility,
    mist: new Float32Array(count),
  };
}

export function fieldIndex(size: number, x: number, z: number): number {
  const cx = Math.max(0, Math.min(size - 1, Math.round(x)));
  const cz = Math.max(0, Math.min(size - 1, Math.round(z)));
  return cz * size + cx;
}

export function sampleMacroField(
  field: Float32Array,
  size: number,
  x: number,
  z: number,
): number {
  return field[fieldIndex(size, x, z)] ?? 0;
}

export function buildWarmthSourcesFromBuildings(
  buildings: readonly MacroBuilding[],
): VillageWarmthSource[] {
  const sources: VillageWarmthSource[] = [];
  for (const b of buildings) {
    if (b.condition <= 0.1) continue;
    let radius = 0;
    let strength = 0;
    if (b.kind === "hearth" || b.kind === "landmark") {
      radius = 4.6 + b.tier * 0.4;
      strength = 1.0 * b.condition;
    } else if (b.kind === "lantern") {
      radius = 3.8;
      strength = 0.85 * b.condition;
    } else if (b.kind === "cottage" || b.kind === "store" || b.kind === "workshop") {
      radius = 3.0 + b.tier * 0.35;
      strength = 0.65 * b.condition;
    }
    if (strength > 0) {
      sources.push({ id: b.id, x: b.x, z: b.z, radius, strength });
    }
  }
  return sources;
}

export function updateMacroFields(
  fields: MacroFields,
  buildings: readonly MacroBuilding[],
  mistState: VillageMistState,
  season: MacroSeason,
  dt: number,
): void {
  const size = fields.size;
  const warmthSources = buildWarmthSourcesFromBuildings(buildings);

  // 1. Warmth field (direct radial sum clamped to 1)
  fields.warmth.fill(0);
  for (const src of warmthSources) {
    const r = Math.ceil(src.radius);
    const minX = Math.max(0, Math.floor(src.x - r));
    const maxX = Math.min(size - 1, Math.ceil(src.x + r));
    const minZ = Math.max(0, Math.floor(src.z - r));
    const maxZ = Math.min(size - 1, Math.ceil(src.z + r));
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - src.x;
        const dz = z - src.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= src.radius) continue;
        const falloff = 1 - dist / src.radius;
        const idx = z * size + x;
        fields.warmth[idx] = clamp01(fields.warmth[idx]! + falloff * falloff * src.strength);
      }
    }
  }

  // 2. Traffic field: gentle decay everywhere, then reinforce corridors around buildings
  const trafficDecay = Math.exp(-0.025 * dt);
  for (let i = 0; i < fields.traffic.length; i++) {
    fields.traffic[i] = fields.traffic[i]! * trafficDecay;
  }
  const anchors = buildings.filter((b) => b.kind === "hearth" || b.kind === "dock" || b.kind === "store");
  if (anchors.length > 0 && buildings.length > 1) {
    const reinforcement = clamp01(dt * 0.08);
    for (const b of buildings) {
      const anchor = anchors[0]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(anchor.x - b.x, anchor.z - b.z) * 1.2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = b.x + (anchor.x - b.x) * t;
        const pz = b.z + (anchor.z - b.z) * t;
        const idx = fieldIndex(size, px, pz);
        fields.traffic[idx] = clamp01(fields.traffic[idx]! + reinforcement);
      }
    }
  }

  // 3. Fertility field: seasonal regen, slight drain under gardens
  const seasonRegen =
    season === "spring" ? 0.025 : season === "summer" ? 0.015 : season === "autumn" ? 0.008 : 0.003;
  for (let i = 0; i < fields.fertility.length; i++) {
    fields.fertility[i] = clamp01(fields.fertility[i]! + seasonRegen * dt);
  }
  for (const b of buildings) {
    if (b.kind === "garden") {
      const idx = fieldIndex(size, b.x, b.z);
      fields.fertility[idx] = clamp01(fields.fertility[idx]! - 0.018 * dt);
    }
  }

  // 4. Mist field sampled from active Pale Mist banks (damped by warmth)
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const idx = z * size + x;
      const raw = getMistIntensityAt(mistState, x, z);
      const damp = 1 - fields.warmth[idx]! * 0.72;
      fields.mist[idx] = clamp01(raw * damp);
    }
  }
}
