import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  NEUTRAL_LIVING_PAINT_INPUT,
  SIM_VISUAL_SIGNALS,
  VISUAL_LAYERS,
  VISUAL_SIGNAL_BINDINGS,
  applyLivingPaintUniforms,
  computeLivingPaintParams,
  createLiveVisualState,
  resolveLiveVisualState,
  resolveLivingPaintEffects,
  validateVisualContractCoverage,
  validateVisualContractDocumentation,
  type LivingPaintEffects,
  type LivingPaintInput,
  type LivingPaintParams,
  type SimVisualSignalSpec,
  type VisualLayer,
  type VisualSignalId,
} from "../visualContract";
import { createVillageMeshLayer } from "../buildings";
import { washUniforms } from "../paint";
import { resolveWorld } from "../resolve";
import { createVillageWorld } from "../world";

const BASE_INPUT: LivingPaintInput = {
  wear: 0.5,
  prosperity: 0.5,
  tension: 0.5,
  moisture: 0.5,
  cold: 0.5,
};

const withInput = (overrides: Partial<LivingPaintInput>): LivingPaintInput => ({
  ...BASE_INPUT,
  ...overrides,
});

describe("computeLivingPaintParams", () => {
  it("clamps out-of-range and non-finite inputs to valid bounds", () => {
    const paramKeys: Array<keyof LivingPaintParams> = [
      "saturation",
      "contrast",
      "mossAmount",
      "frostAmount",
      "windowWarmth",
      "eavesDarken",
      "inkWeight",
    ];

    const extremes: LivingPaintInput[] = [
      { wear: -5, prosperity: -2, tension: 99, moisture: -0.1, cold: 3 },
      { wear: 10, prosperity: 4, tension: -7, moisture: 8, cold: -3 },
      {
        wear: Number.NaN,
        prosperity: Number.POSITIVE_INFINITY,
        tension: Number.NEGATIVE_INFINITY,
        moisture: Number.NaN,
        cold: Number.POSITIVE_INFINITY,
      },
    ];

    for (const input of extremes) {
      const params = computeLivingPaintParams(input);
      for (const key of paramKeys) {
        expect(Number.isFinite(params[key])).toBe(true);
        expect(params[key]).toBeGreaterThanOrEqual(0);
        expect(params[key]).toBeLessThanOrEqual(1);
      }
    }

    // Out-of-range values behave exactly like their clamped equivalents.
    expect(
      computeLivingPaintParams({
        wear: -3,
        prosperity: 2,
        tension: -1,
        moisture: 5,
        cold: 2,
      })
    ).toEqual(
      computeLivingPaintParams({
        wear: 0,
        prosperity: 1,
        tension: 0,
        moisture: 1,
        cold: 1,
      })
    );
  });

  it("is deterministic for identical inputs", () => {
    const a = computeLivingPaintParams(BASE_INPUT);
    const b = computeLivingPaintParams(BASE_INPUT);
    expect(a).toEqual(b);
  });

  it("lowers saturation and raises mossAmount/eavesDarken as wear rises", () => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((wear) =>
      computeLivingPaintParams(withInput({ wear }))
    );

    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]!.saturation).toBeLessThan(samples[i - 1]!.saturation);
      expect(samples[i]!.mossAmount).toBeGreaterThan(
        samples[i - 1]!.mossAmount
      );
      expect(samples[i]!.eavesDarken).toBeGreaterThan(
        samples[i - 1]!.eavesDarken
      );
    }
  });

  it("raises frostAmount and lowers windowWarmth as cold rises", () => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((cold) =>
      computeLivingPaintParams(withInput({ cold }))
    );

    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]!.frostAmount).toBeGreaterThan(
        samples[i - 1]!.frostAmount
      );
      expect(samples[i]!.windowWarmth).toBeLessThan(
        samples[i - 1]!.windowWarmth
      );
    }
  });

  it("boosts saturation and windowWarmth as prosperity rises", () => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((prosperity) =>
      computeLivingPaintParams(withInput({ prosperity }))
    );

    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]!.saturation).toBeGreaterThan(
        samples[i - 1]!.saturation
      );
      expect(samples[i]!.windowWarmth).toBeGreaterThan(
        samples[i - 1]!.windowWarmth
      );
    }
  });

  it("boosts contrast and inkWeight as tension rises", () => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((tension) =>
      computeLivingPaintParams(withInput({ tension }))
    );

    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]!.contrast).toBeGreaterThan(samples[i - 1]!.contrast);
      expect(samples[i]!.inkWeight).toBeGreaterThan(
        samples[i - 1]!.inkWeight
      );
    }
  });

  it("reuses the provided out object without allocating a replacement", () => {
    const out: LivingPaintParams = {
      saturation: -1,
      contrast: -1,
      mossAmount: -1,
      frostAmount: -1,
      windowWarmth: -1,
      eavesDarken: -1,
      inkWeight: -1,
    };

    const first = computeLivingPaintParams(
      withInput({ wear: 0.2, prosperity: 0.8 }),
      out
    );
    expect(first).toBe(out);
    expect(out).toEqual(
      computeLivingPaintParams(withInput({ wear: 0.2, prosperity: 0.8 }))
    );

    const second = computeLivingPaintParams(
      withInput({ wear: 0.9, prosperity: 0.1, tension: 0.7 }),
      out
    );
    expect(second).toBe(out);
    expect(out).toEqual(
      computeLivingPaintParams(
        withInput({ wear: 0.9, prosperity: 0.1, tension: 0.7 })
      )
    );
    expect(Object.keys(out).sort()).toEqual([
      "contrast",
      "eavesDarken",
      "frostAmount",
      "inkWeight",
      "mossAmount",
      "saturation",
      "windowWarmth",
    ]);
  });
});

describe("SIM_VISUAL_SIGNALS", () => {
  const expectedSignals: readonly VisualSignalId[] = [
    "settlementTrade",
    "residentCargo",
    "projectWork",
    "crossingState",
    "homesCensus",
    "fallow",
    "irrigation",
    "wear",
    "season",
    "highWater",
    "trade/traffic",
    "shortage",
    "decisionTrace",
    "lifecycle",
    "housingTier",
    "structureKind",
    "tradeTier",
  ];
  const allowedLayers: readonly VisualLayer[] = [
    "hero-kit",
    "modular-socket",
    "living-paint",
    "ground-overlay",
    "dynamic-motion",
    "critter-prop",
  ];
  const allowedStatuses: readonly SimVisualSignalSpec["status"][] = [
    "live",
    "partial",
    "planned",
  ];

  it("registers every contracted signal exactly once", () => {
    const ids = SIM_VISUAL_SIGNALS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...expectedSignals].sort());
    expect(SIM_VISUAL_SIGNALS).toHaveLength(expectedSignals.length);
  });

  it("gives every signal complete, valid read metadata and cost budgets", () => {
    for (const spec of SIM_VISUAL_SIGNALS) {
      expect(allowedLayers).toContain(spec.layer);
      expect(allowedStatuses).toContain(spec.status);
      expect(spec.primaryRead.trim().length).toBeGreaterThan(0);
      expect(spec.secondaryFlourish.trim().length).toBeGreaterThan(0);
      expect(spec.costBudget.trim().length).toBeGreaterThan(0);
    }
  });

  it("documents the exact missing read for every partial signal", () => {
    const partial = SIM_VISUAL_SIGNALS.filter(
      (spec) => spec.status === "partial"
    );
    expect(partial.length).toBeGreaterThan(0);
    for (const spec of partial) {
      expect(spec.missingRead?.trim().length ?? 0).toBeGreaterThan(0);
    }
    for (const spec of SIM_VISUAL_SIGNALS.filter(
      (candidate) => candidate.status === "live"
    )) {
      expect(spec.missingRead).toBeUndefined();
    }
    expect(
      SIM_VISUAL_SIGNALS.filter((spec) => spec.status === "partial").map(
        (spec) => spec.id
      )
    ).toEqual(["shortage"]);
  });

  it("binds every signal to real renderer modules, runtime nodes and tests", () => {
    const report = validateVisualContractCoverage();
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.checkedSignals).toBe(SIM_VISUAL_SIGNALS.length);
    expect(report.missingBindings).toEqual([]);
    expect(report.layerMismatches).toEqual([]);
    expect(report.invalidSpecs).toEqual([]);
    expect(Object.keys(report.bindingsByLayer).sort()).toEqual(
      [...VISUAL_LAYERS].sort()
    );
    expect(
      Object.values(report.bindingsByLayer).reduce((sum, n) => sum + n, 0)
    ).toBe(SIM_VISUAL_SIGNALS.length);

    const repoRoot = fileURLToPath(
      new URL("../../../../..", import.meta.url)
    );
    for (const binding of VISUAL_SIGNAL_BINDINGS) {
      for (const file of [...binding.rendererModules, ...binding.testFiles]) {
        expect(
          fs.existsSync(path.join(repoRoot, file)),
          `${binding.id} missing ${file}`
        ).toBe(true);
      }
      // Prove runtime node names are emitted by an actual renderer module,
      // not merely declared inside visualContract.ts itself.
      const runtimeSources = binding.rendererModules
        .filter((file) => !/visualContract\.ts$/.test(file))
        .map((file) => fs.readFileSync(path.join(repoRoot, file), "utf8"))
        .join("\n");
      for (const node of binding.runtimeNodes) {
        expect(
          runtimeSources.includes(node),
          `${binding.id} node ${node} not found in renderer modules`
        ).toBe(true);
      }
    }
  });

  it("keeps VISUAL_READ_CONTRACT.md rows in lockstep with the typed contract", () => {
    const repoRoot = fileURLToPath(
      new URL("../../../../..", import.meta.url)
    );
    const markdown = fs.readFileSync(
      path.join(repoRoot, "docs/village/VISUAL_READ_CONTRACT.md"),
      "utf8"
    );
    const report = validateVisualContractDocumentation(markdown);
    expect(report.missingRows).toEqual([]);
    expect(report.layerMismatches).toEqual([]);
    expect(report.statusMismatches).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("reports missing, duplicate and mismatched signal bindings", () => {
    const incomplete = validateVisualContractCoverage(
      SIM_VISUAL_SIGNALS,
      VISUAL_SIGNAL_BINDINGS.slice(1).map((binding, index) =>
        index === 0
          ? { ...binding, layer: "ground-overlay" as VisualLayer }
          : binding
      )
    );
    expect(incomplete.ok).toBe(false);
    expect(incomplete.missingBindings.length).toBeGreaterThan(0);
    expect(incomplete.layerMismatches.length).toBeGreaterThan(0);
  });
});

describe("live visual state resolution", () => {
  it("resolves fresh bloom daylight to identity effects, preserving authored art", () => {
    const state = resolveLiveVisualState({
      season: "bloom",
      wear: { age: 0 },
    });
    expect(state.livingPaintInput).toEqual(NEUTRAL_LIVING_PAINT_INPUT);
    expect(state.effects).toEqual({
      saturationScale: 1,
      contrastScale: 1,
      moss: 0,
      frost: 0,
      eavesDarken: 0,
      windowWarmthScale: 1,
      inkWeight: 0,
      inkOpacityScale: 1,
    });
    const params = computeLivingPaintParams(NEUTRAL_LIVING_PAINT_INPUT);
    const effects = resolveLivingPaintEffects(params);
    expect(effects.saturationScale).toBeCloseTo(1, 10);
    expect(effects.windowWarmthScale).toBeCloseTo(1, 10);
    expect(effects.inkOpacityScale).toBeCloseTo(1, 10);
  });

  it("raises frost in winter and drives wear and internal paint scalars monotonically", () => {
    const winter = resolveLiveVisualState({ season: "winter" });
    expect(winter.livingPaintInput.cold).toBe(1);
    expect(winter.livingPaint.frostAmount).toBeGreaterThan(0.5);
    expect(winter.effects.frost).toBeGreaterThan(0.4);
    expect(winter.signals.find((s) => s.id === "season")?.weight).toBe(1);
    expect(winter.signals.find((s) => s.id === "highWater")?.active).toBe(false);

    const worn = resolveLiveVisualState({
      season: "bloom",
      wear: { age: 0.9, overgrowth: 0.8, scorch: 0.4 },
    });
    expect(worn.effects.moss).toBeGreaterThan(0.2);
    expect(worn.effects.eavesDarken).toBeGreaterThan(0.1);
    expect(worn.effects.saturationScale).toBeLessThan(1);

    const warm = resolveLiveVisualState({
      season: "bloom",
      prosperity: 0.95,
      tension: 0.1,
    });
    const cool = resolveLiveVisualState({
      season: "bloom",
      prosperity: 0.05,
      tension: 0.1,
    });
    expect(warm.effects.saturationScale).toBeGreaterThan(
      cool.effects.saturationScale
    );
    expect(warm.effects.windowWarmthScale).toBeGreaterThan(
      cool.effects.windowWarmthScale
    );

    const hard = resolveLiveVisualState({
      season: "bloom",
      tension: 0.95,
    });
    const soft = resolveLiveVisualState({
      season: "bloom",
      tension: 0.05,
    });
    expect(hard.effects.contrastScale).toBeGreaterThan(soft.effects.contrastScale);
    expect(hard.effects.inkWeight).toBeGreaterThan(soft.effects.inkWeight);
    expect(hard.effects.inkOpacityScale).toBeGreaterThan(1);
  });

  it("weights the village signals independently from the internal paint scalars", () => {
    const state = resolveLiveVisualState({
      season: "bloom",
      settlementTrade: 0.9,
      residentCargo: 0.6,
      projectWork: 0.4,
      crossingState: 0.5,
      homesCensus: 0.3,
      fallow: 0.2,
      irrigation: 0.7,
      shortage: 0.1,
    });
    expect(state.signals.find((s) => s.id === "settlementTrade")?.weight).toBe(0.9);
    expect(state.signals.find((s) => s.id === "residentCargo")?.weight).toBe(0.6);
    expect(state.signals.find((s) => s.id === "projectWork")?.weight).toBe(0.4);
    expect(state.signals.find((s) => s.id === "crossingState")?.weight).toBe(0.5);
    expect(state.signals.find((s) => s.id === "homesCensus")?.weight).toBe(0.3);
    expect(state.signals.find((s) => s.id === "fallow")?.weight).toBe(0.2);
    expect(state.signals.find((s) => s.id === "irrigation")?.weight).toBe(0.7);
    expect(state.signals.find((s) => s.id === "shortage")?.weight).toBe(0.1);
    expect(state.activeSignalIds).toEqual(
      expect.arrayContaining([
        "settlementTrade",
        "residentCargo",
        "projectWork",
        "crossingState",
        "homesCensus",
        "fallow",
        "irrigation",
        "season",
        "shortage",
      ])
    );
    expect(state.activeSignalIds as readonly string[]).not.toContain(
      "territory"
    );
  });

  it("reuses the live state container, signals and params without reallocating", () => {
    const out = createLiveVisualState();
    const signalRef = out.signals[0];
    const paramsRef = out.livingPaint;
    const inputRef = out.livingPaintInput;
    const effectsRef = out.effects;
    const idsRef = out.activeSignalIds;
    const first = resolveLiveVisualState(
      {
        season: "winter",
        wear: { age: 0.4 },
        prosperity: 0.7,
        tension: 0.6,
        lifecycle: "complete",
        highWater: 0.25,
        traffic: 0.8,
        residentCargo: 0.6,
        projectWork: 0.4,
      },
      out
    );
    expect(first).toBe(out);
    expect(first.signals[0]).toBe(signalRef);
    expect(first.livingPaint).toBe(paramsRef);
    expect(first.livingPaintInput).toBe(inputRef);
    expect(first.effects).toBe(effectsRef);
    expect(first.activeSignalIds).toBe(idsRef);
    expect(first.coverage.total).toBe(SIM_VISUAL_SIGNALS.length);
    expect(first.coverage.active).toBe(first.activeSignalIds.length);
    expect(first.activeSignalIds).toEqual(
      expect.arrayContaining([
        "season",
        "wear",
        "lifecycle",
        "trade/traffic",
        "residentCargo",
        "projectWork",
      ])
    );
    expect(first.signals.find((s) => s.id === "trade/traffic")?.weight).toBe(
      0.8
    );

    const second = resolveLiveVisualState({ season: "bloom" }, out);
    expect(second).toBe(out);
    expect(second.signals[0]).toBe(signalRef);
    expect(second.livingPaint).toBe(paramsRef);
    expect(second.effects).toBe(effectsRef);
    expect(second.activeSignalIds).toBe(idsRef);
    expect(second.activeSignalIds.length).toBeLessThan(
      first.activeSignalIds.length + 10
    );
  });

  it("applies effects into shared wash uniforms structurally", () => {
    const effects: LivingPaintEffects = {
      saturationScale: 1.12,
      contrastScale: 1.04,
      moss: 0.3,
      frost: 0.65,
      eavesDarken: 0.2,
      windowWarmthScale: 1.15,
      inkWeight: 0.4,
      inkOpacityScale: 1.168,
    };
    const target = {
      uLiveSaturation: { value: 0 },
      uLiveContrast: { value: 0 },
      uLiveMoss: { value: 0 },
      uLiveFrost: { value: 0 },
      uLiveEaves: { value: 0 },
      uLiveInk: { value: 0 },
    };
    applyLivingPaintUniforms(effects, target);
    expect(target.uLiveSaturation.value).toBe(1.12);
    expect(target.uLiveContrast.value).toBe(1.04);
    expect(target.uLiveMoss.value).toBe(0.3);
    expect(target.uLiveFrost.value).toBe(0.65);
    expect(target.uLiveEaves.value).toBe(0.2);
    expect(target.uLiveInk.value).toBe(0.4);
  });

  it("renders resolved living paint into the live mesh layer without new resources", () => {
    const layer = createVillageMeshLayer();
    const saved = {
      saturation: washUniforms.uLiveSaturation.value,
      contrast: washUniforms.uLiveContrast.value,
      moss: washUniforms.uLiveMoss.value,
      frost: washUniforms.uLiveFrost.value,
      eaves: washUniforms.uLiveEaves.value,
      ink: washUniforms.uLiveInk.value,
    };
    try {
      const world = createVillageWorld(42);
      const state = world.getState();
      const plan = resolveWorld(state);
      const cottage = plan.buildings.find((b) => b.kind === "cottage")!;
      const key = `${cottage.x},${cottage.z}`;
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "complete",
              wear: { age: 0 },
              season: "bloom",
              prosperity: 0.95,
              tension: 0.9,
              moisture: 0.2,
              cold: 0,
            },
          ],
        ])
      );
      layer.setSeason("bloom");
      layer.sync(state, plan);
      // Settle the building pop-in so the shared static batch is built before
      // snapshotting resources; subsequent living-paint updates must reuse it.
      for (let i = 0; i < 4; i += 1) {
        layer.update(0.1, i * 0.1, false);
      }
      const live = layer.getLiveVisualState();
      expect(live.livingPaintInput.prosperity).toBeCloseTo(0.95, 6);
      expect(live.livingPaintInput.tension).toBeCloseTo(0.9, 6);
      expect(live.effects.saturationScale).toBeGreaterThan(1);
      expect(live.effects.contrastScale).toBeGreaterThan(1);
      expect(live.effects.inkWeight).toBeGreaterThan(0);
      expect(washUniforms.uLiveSaturation.value).toBeCloseTo(
        live.effects.saturationScale,
        6
      );
      expect(washUniforms.uLiveContrast.value).toBeCloseTo(
        live.effects.contrastScale,
        6
      );
      expect(washUniforms.uLiveInk.value).toBeCloseTo(live.effects.inkWeight, 6);
      expect(live.coverage.total).toBe(SIM_VISUAL_SIGNALS.length);

      const materialUuids = new Set<string>();
      const geometryUuids = new Set<string>();
      const textureUuids = new Set<string>();
      layer.group.traverse((node) => {
        const mesh = node as {
          material?: { uuid?: string; map?: { uuid?: string } | null };
          geometry?: { uuid?: string };
        };
        if (mesh.material?.uuid) materialUuids.add(mesh.material.uuid);
        if (mesh.material?.map?.uuid) textureUuids.add(mesh.material.map.uuid);
        if (mesh.geometry?.uuid) geometryUuids.add(mesh.geometry.uuid);
      });
      const childCount = layer.group.children.length;
      for (let i = 0; i < 10; i += 1) {
        layer.update(0.1, i * 0.1, true);
      }
      const afterMaterials = new Set<string>();
      const afterGeometries = new Set<string>();
      const afterTextures = new Set<string>();
      layer.group.traverse((node) => {
        const mesh = node as {
          material?: { uuid?: string; map?: { uuid?: string } | null };
          geometry?: { uuid?: string };
        };
        if (mesh.material?.uuid) afterMaterials.add(mesh.material.uuid);
        if (mesh.material?.map?.uuid) afterTextures.add(mesh.material.map.uuid);
        if (mesh.geometry?.uuid) afterGeometries.add(mesh.geometry.uuid);
      });
      expect(afterMaterials.size).toBe(materialUuids.size);
      expect(afterGeometries.size).toBe(geometryUuids.size);
      expect(afterTextures.size).toBe(textureUuids.size);
      expect(layer.group.children.length).toBe(childCount);
    } finally {
      washUniforms.uLiveSaturation.value = saved.saturation;
      washUniforms.uLiveContrast.value = saved.contrast;
      washUniforms.uLiveMoss.value = saved.moss;
      washUniforms.uLiveFrost.value = saved.frost;
      washUniforms.uLiveEaves.value = saved.eaves;
      washUniforms.uLiveInk.value = saved.ink;
      layer.dispose();
    }
  });
});
