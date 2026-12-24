/**
 * Live Macro Village & Pale Mist controller for `/village`.
 *
 * Drives `@blocks/core`'s map-level / civilization-scoped simulation
 * (`villageMacro`) — seasonal clock, macro cycles, organic building evolution,
 * warmth/traffic/fertility/mist fields, and dumb ambient resident steering —
 * and feeds the Pale Mist watercolor visual layer directly from `macroState.mist`.
 */

import * as THREE from "three";
import { villageLive, villageMacro } from "@blocks/core";

import {
  createMacroVisualLayer,
  type MacroVisualLayer,
} from "./macroVisuals";
import {
  createMistVisualLayer,
  type MistVisualLayer,
  type MistWarmthSource,
} from "./mistVisuals";

export interface MacroEventSiteInput {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly z: number;
}

export interface MacroEventResidentInput {
  readonly x: number;
  readonly z: number;
}

export interface MacroEventsUpdateInput {
  readonly dt: number;
  readonly elapsedSeconds: number;
  readonly tick: number;
  readonly seed: number;
  readonly sites: readonly MacroEventSiteInput[];
  readonly residents: readonly MacroEventResidentInput[];
  readonly buildableMask?: Uint8Array;
  readonly heightMap?: Float32Array;
}

export interface MacroEventsSummary {
  readonly mist: {
    readonly activeBanks: number;
    readonly maxIntensity: number;
    readonly erodedSites: number;
  };
  readonly macro: villageMacro.MacroStepSummary;
}

export interface MacroEventsController {
  readonly group: THREE.Group;
  update(input: MacroEventsUpdateInput): void;
  drainWorldActions(): villageMacro.MacroWorldAction[];
  getDirectives(): villageMacro.MacroDirective[];
  getMistState(): villageLive.VillageMistState;
  getMacroState(): villageMacro.MacroVillageState;
  getSummary(): MacroEventsSummary;
  dispose(): void;
}

function toMacroBuildingKind(kind: string): villageMacro.MacroBuildingKind {
  if (kind === "hearth") return "hearth";
  if (kind === "garden" || kind === "farm") return "garden";
  if (kind === "dock" || kind === "pier") return "dock";
  if (kind === "store" || kind === "storehouse") return "store";
  if (kind === "workshop" || kind === "mill") return "workshop";
  if (kind === "lantern") return "lantern";
  if (kind === "landmark" || kind === "hall") return "landmark";
  return "cottage";
}

function isWarmthSite(kind: string): boolean {
  return (
    kind === "cottage" ||
    kind === "home" ||
    kind === "hearth" ||
    kind === "lantern" ||
    kind === "store" ||
    kind === "storehouse" ||
    kind === "landmark"
  );
}

export function createMacroEventsController(): MacroEventsController {
  const group = new THREE.Group();
  group.name = "village-pale-mist";

  const mistLayer: MistVisualLayer = createMistVisualLayer({
    islandSize: 24,
    cloudCount: 22,
  });
  group.add(mistLayer.group);

  const macroVisuals: MacroVisualLayer = createMacroVisualLayer();
  group.add(macroVisuals.group);

  let macroState = villageMacro.createMacroVillage({
    seed: 42,
    gridSize: 24,
    residentCount: 8,
  });
  const visualWarmthSources: MistWarmthSource[] = [];
  const mappedSitesBuffer: { id: string; kind: villageMacro.MacroBuildingKind; x: number; z: number }[] = [];
  let disposed = false;

  function update(input: MacroEventsUpdateInput): void {
    if (disposed) return;
    const dt = Number.isFinite(input.dt) ? Math.max(0, Math.min(0.1, input.dt)) : 0;
    macroState.seed = input.seed;
    if (input.buildableMask) {
      macroState.buildableMask = input.buildableMask;
    }

    if (input.sites.length > 0) {
      const sites = input.sites;
      if (mappedSitesBuffer.length !== sites.length) {
        mappedSitesBuffer.length = sites.length;
      }
      for (let i = 0; i < sites.length; i += 1) {
        const site = sites[i]!;
        const kind = toMacroBuildingKind(site.kind);
        const existing = mappedSitesBuffer[i];
        if (existing) {
          existing.id = site.id;
          existing.kind = kind;
          existing.x = site.x;
          existing.z = site.z;
        } else {
          mappedSitesBuffer[i] = { id: site.id, kind, x: site.x, z: site.z };
        }
      }
      villageMacro.syncMacroBuildings(macroState, mappedSitesBuffer);
    }

    villageMacro.stepMacroVillage(macroState, dt);

    let warmthCount = 0;
    for (const b of macroState.buildings) {
      if (!isWarmthSite(b.kind)) continue;
      const radius =
        b.kind === "hearth" || b.kind === "lantern" || b.kind === "landmark" ? 3.8 : 2.8;
      const intensity =
        (b.kind === "hearth" || b.kind === "landmark" ? 1 : 0.8) * b.condition;
      const existing = visualWarmthSources[warmthCount];
      if (existing) {
        existing.id = b.id;
        existing.x = b.x;
        existing.z = b.z;
        existing.radius = radius;
        existing.intensity = intensity;
      } else {
        visualWarmthSources.push({
          id: b.id,
          x: b.x,
          z: b.z,
          radius,
          intensity,
        });
      }
      warmthCount += 1;
    }
    visualWarmthSources.length = warmthCount;

    let maxMistIntensity = 0;
    for (const bank of macroState.mist.banks) {
      if (bank.intensity > maxMistIntensity) maxMistIntensity = bank.intensity;
    }

    mistLayer.update(dt, {
      active: macroState.mist.banks.length > 0 && maxMistIntensity > 0.01,
      intensity: Math.min(1, maxMistIntensity * 1.15),
      warmthSources: visualWarmthSources,
    });

    macroVisuals.update(dt, macroState, input.heightMap);
  }

  function getSummary(): MacroEventsSummary {
    const macroSummary = villageMacro.getMacroSummary(macroState);
    return {
      mist: {
        activeBanks: macroSummary.mistBankCount,
        maxIntensity: macroSummary.maxMistIntensity,
        erodedSites: Object.keys(macroState.mist.erosionBySite).length,
      },
      macro: macroSummary,
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    mistLayer.dispose();
    macroVisuals.dispose();
    group.removeFromParent();
  }

  function drainWorldActions(): villageMacro.MacroWorldAction[] {
    const pending = macroState.pendingWorldActions;
    if (!pending || pending.length === 0) return [];
    macroState.pendingWorldActions = [];
    return pending;
  }

  return {
    group,
    update,
    drainWorldActions,
    getDirectives: () => macroState.directives ?? [],
    getMistState: () => macroState.mist,
    getMacroState: () => macroState,
    getSummary,
    dispose,
  };
}
