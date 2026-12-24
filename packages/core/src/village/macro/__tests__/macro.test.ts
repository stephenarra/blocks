import { describe, expect, it } from "vitest";
import {
  computeMacroInfrastructure,
  createMacroVillage,
  detectMacroDistricts,
  getMacroSummary,
  sampleMacroField,
  stepMacroVillage,
  syncMacroBuildings,
} from "../index";

describe("macro village simulation", () => {
  it("runs 180 seconds deterministically and evolves without plateauing", () => {
    const a = createMacroVillage({ seed: 42 });
    const b = createMacroVillage({ seed: 42 });

    const startBuildings = a.buildings.length;
    const dt = 0.5;
    for (let i = 0; i < 360; i++) {
      stepMacroVillage(a, dt);
      stepMacroVillage(b, dt);
    }

    const sumA = getMacroSummary(a);
    const sumB = getMacroSummary(b);

    expect(sumA.buildingCount).toBe(sumB.buildingCount);
    expect(sumA.ledger.prosperity).toBeCloseTo(sumB.ledger.prosperity, 6);
    expect(sumA.season).toBe("autumn");
    expect(sumA.buildingCount).toBeGreaterThan(startBuildings);
    expect(sumA.residentCount).toBeGreaterThan(8);
    expect(sumA.layoutScore).toBeGreaterThan(0);
    expect(sumA.averageTier).toBeGreaterThan(0.5);
    expect(a.log.length).toBeGreaterThan(0);
  });

  it("adapts map fields immediately when player adds or moves a building", () => {
    const state = createMacroVillage({ seed: 7 });
    stepMacroVillage(state, 0.5);

    const beforeWarmth = sampleMacroField(state.fields.warmth, state.gridSize, 4, 4);
    syncMacroBuildings(state, [
      ...state.buildings.filter((b) => b.pinned).map((b) => ({ id: b.id, kind: b.kind, x: b.x, z: b.z })),
      { id: "player-lantern", kind: "lantern", x: 4, z: 4 },
    ]);
    stepMacroVillage(state, 0.5);
    const afterWarmth = sampleMacroField(state.fields.warmth, state.gridSize, 4, 4);

    expect(afterWarmth).toBeGreaterThan(beforeWarmth);
  });

  it("keeps ambient residents bounded and moving independently", () => {
    const state = createMacroVillage({ seed: 99, residentCount: 6 });
    const startX = state.residents.map((r) => r.x);
    for (let i = 0; i < 120; i++) {
      stepMacroVillage(state, 0.25);
    }
    const moved = state.residents.some((r, idx) => Math.abs(r.x - startX[idx]!) > 0.1);
    expect(moved).toBe(true);
    for (const r of state.residents) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x).toBeLessThanOrEqual(state.gridSize);
      expect(r.z).toBeGreaterThanOrEqual(0);
      expect(r.z).toBeLessThanOrEqual(state.gridSize);
      for (const b of state.buildings) {
        expect(Math.hypot(r.x - b.x, r.z - b.z)).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it("keeps changing over 600s with uncapped prosperity and rolling eras", () => {
    const state = createMacroVillage({ seed: 42 });
    let prevChanges = 0;
    let lateWindowChanges = 0;

    for (let t = 0; t < 600; t++) {
      stepMacroVillage(state, 1);
      if (t === 479) {
        prevChanges = state.changeCount;
      }
    }
    lateWindowChanges = state.changeCount - prevChanges;

    const sum = getMacroSummary(state);
    expect(sum.ledger.prosperity).toBeGreaterThan(400);
    expect(sum.era).toBeGreaterThan(1);
    expect(lateWindowChanges).toBeGreaterThan(0);
  });

  it("detects emergent districts dynamically and fades ghost foundations over time", () => {
    const state = createMacroVillage({
      seed: 12,
      buildings: [
        { id: "h0", kind: "hearth", x: 10, z: 10, pinned: true },
        { id: "c0", kind: "cottage", x: 8, z: 10, pinned: true },
        { id: "c1", kind: "cottage", x: 12, z: 10, pinned: true },
        { id: "g0", kind: "garden", x: 10, z: 14, pinned: true },
        { id: "s0", kind: "store", x: 12, z: 14, pinned: true },
        { id: "d0", kind: "dock", x: 10, z: 20, pinned: true },
        { id: "w0", kind: "workshop", x: 12, z: 20, pinned: true },
        { id: "l0", kind: "lantern", x: 6, z: 6, pinned: true },
        { id: "l1", kind: "lantern", x: 8, z: 6, pinned: true },
        { id: "old", kind: "cottage", x: 18, z: 18, pinned: false },
      ],
    });

    const kinds = new Set(state.districts.map((d) => d.kind));
    expect(kinds.has("hamlet")).toBe(true);
    expect(kinds.has("market_terrace")).toBe(true);
    expect(kinds.has("harbor_quarter")).toBe(true);
    expect(kinds.has("lantern_walk")).toBe(true);

    // Force an unpinned building into decay so a ghost foundation is created
    const oldBuilding = state.buildings.find((b) => b.id === "old")!;
    oldBuilding.condition = 0.05;
    state.nextGrowthAtSeconds = 0;
    stepMacroVillage(state, 1);

    expect(state.ghosts.length).toBeGreaterThan(0);
    expect(getMacroSummary(state).ghostCount).toBe(state.ghosts.length);
    const initialTtl = state.ghosts[0]!.ttlSeconds;

    stepMacroVillage(state, 2);
    expect(state.ghosts[0]!.ttlSeconds).toBeLessThan(initialTtl);

    // Step past maxTtlSeconds (45s) and confirm ghosts expire cleanly
    for (let i = 0; i < 30; i++) {
      stepMacroVillage(state, 2);
    }
    expect(state.ghosts.some((g) => g.id.startsWith("ghost-old-decay"))).toBe(false);
  });

  it("clears an obstructing building when residents get trapped between footprints", () => {
    const state = createMacroVillage({ seed: 42 });
    state.buildings.push(
      { id: "blocker-a", kind: "cottage", x: 10.0, z: 10.0, tier: 1, condition: 1, ageSeconds: 10, pinned: false },
      { id: "blocker-b", kind: "store", x: 11.2, z: 10.0, tier: 1, condition: 1, ageSeconds: 10, pinned: false },
    );
    const resident = state.residents[0]!;
    resident.x = 10.6;
    resident.z = 10.0;
    resident.targetX = 10.6;
    resident.targetZ = 14.0;
    resident.stuckSeconds = 1.6;

    stepMacroVillage(state, 0.5);

    const remainingBlockers = state.buildings.filter((b) => b.id === "blocker-a" || b.id === "blocker-b");
    expect(remainingBlockers.length).toBeLessThan(2);
    expect(state.log.some((entry) => entry.kind === "clear")).toBe(true);
    expect(state.ghosts.some((g) => g.id.includes("clear"))).toBe(true);
    expect(resident.stuckSeconds ?? 0).toBe(0);
  });

  it("detects a cliff_lookout district when buildableMask marks cliff shelf tiles", () => {
    const gridSize = 24;
    const mask = new Uint8Array(gridSize * gridSize).fill(1);
    mask[4 * gridSize + 4] = 2;
    mask[4 * gridSize + 6] = 2;

    const districts = detectMacroDistricts(
      [
        { id: "c1", kind: "cottage", x: 4, z: 4, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
        { id: "c2", kind: "lantern", x: 6, z: 4, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
      ],
      mask,
      gridSize,
    );

    const lookout = districts.find((d) => d.kind === "cliff_lookout");
    expect(lookout).toBeDefined();
    expect(lookout?.label).toBe("Cliff Lookout");
  });

  it("computes cobble on high-traffic tiles and cliff_step adjacent to cliff buildings while skipping water", () => {
    const state = createMacroVillage({
      seed: 15,
      gridSize: 12,
      buildings: [
        { id: "cliff-house", kind: "cottage", x: 2, z: 2, pinned: true },
      ],
    });
    const mask = new Uint8Array(12 * 12).fill(1);
    mask[2 * 12 + 2] = 2; // cliff shelf building
    mask[2 * 12 + 3] = 0; // water tile directly toward center (x+1)
    mask[3 * 12 + 2] = 1; // walkable lowland tile toward center (z+1)
    state.buildableMask = mask;
    state.fields.traffic[5 * 12 + 5] = 0.75; // high traffic lowland tile
    state.fields.traffic[2 * 12 + 3] = 0.9; // high traffic water tile (must be skipped)

    const infra = computeMacroInfrastructure(state);
    expect(infra.some((c) => c.kind === "cobble" && c.x === 5 && c.z === 5)).toBe(true);
    expect(infra.some((c) => c.x === 3 && c.z === 2)).toBe(false);
    expect(infra.some((c) => c.kind === "cliff_step" && c.x === 2 && c.z === 3)).toBe(true);
  });

  it("spawns and advances an era project from stage 0 to 3 and logs completion once", () => {
    const state = createMacroVillage({ seed: 21 });
    state.activeProject = undefined;

    stepMacroVillage(state, 0.5);
    expect(getMacroSummary(state).activeProject).toBeDefined();
    expect(getMacroSummary(state).activeProject?.stage).toBe(0);

    let completionLogCount = 0;
    let sawCompletion = false;
    for (let i = 0; i < 120; i++) {
      stepMacroVillage(state, 1);
      if (!sawCompletion && getMacroSummary(state).activeProject?.stage === 3) {
        sawCompletion = true;
        completionLogCount = state.log.filter((e) => e.message.includes("Completed the Era")).length;
      }
    }

    const sum = getMacroSummary(state);
    expect(sum.activeProject?.stage).toBe(3);
    expect(sum.activeProject?.progress).toBeGreaterThanOrEqual(0.75);
    expect(completionLogCount).toBe(1);
  });
});
