import { describe, expect, it } from "vitest";
import {
  createErrandBoard,
  type BlueprintSite,
  type ErrandBoardSnapshot,
} from "../errandBoard";
import {
  createSceneRegister,
  type ActiveLifeScene,
} from "../lifeScenes";
import {
  evaluateLivingFabric,
  type LivingFabricPlan,
} from "../livingFabric";
import { applyVillageCommand, createStarterVillage } from "../rules";
import { VILLAGE_GRID_SIZE, type VillageWorld } from "../schema";

function isInGrid(gx: number, gz: number): boolean {
  return (
    Number.isInteger(gx) &&
    Number.isInteger(gz) &&
    gx >= 0 &&
    gx < VILLAGE_GRID_SIZE &&
    gz >= 0 &&
    gz < VILLAGE_GRID_SIZE
  );
}

function assertBoardInvariants(snapshot: ErrandBoardSnapshot): void {
  for (const store of snapshot.stores) {
    expect(isInGrid(store.gx, store.gz)).toBe(true);
    expect(store.items.length).toBeLessThanOrEqual(store.capacity);
  }
  for (const bp of snapshot.blueprints) {
    expect(isInGrid(bp.gx, bp.gz)).toBe(true);
  }
}

function assertSceneInvariants(activeScenes: ActiveLifeScene[]): void {
  const seenCast = new Set<string>();
  for (const scene of activeScenes) {
    expect(isInGrid(scene.gx, scene.gz)).toBe(true);
    for (const participant of scene.participants) {
      expect(seenCast.has(participant)).toBe(false);
      seenCast.add(participant);
    }
  }
}

function assertLivingFabricInvariants(plan: LivingFabricPlan): void {
  for (const prop of plan.props) {
    expect(isInGrid(prop.gx, prop.gz)).toBe(true);
    if (prop.targetGx !== undefined) {
      expect(
        Number.isInteger(prop.targetGx) &&
          prop.targetGx >= 0 &&
          prop.targetGx < VILLAGE_GRID_SIZE
      ).toBe(true);
    }
    if (prop.targetGz !== undefined) {
      expect(
        Number.isInteger(prop.targetGz) &&
          prop.targetGz >= 0 &&
          prop.targetGz < VILLAGE_GRID_SIZE
      ).toBe(true);
    }
  }
}

function runSimulationHarness(seed: number, ticks: number, dt: number) {
  let world: VillageWorld = createStarterVillage("meadow_island", seed);
  const errandBoard = createErrandBoard(seed);
  const sceneRegister = createSceneRegister(seed);

  errandBoard.sync(world);

  const baselineFabric = evaluateLivingFabric(world);
  assertLivingFabricInvariants(baselineFabric);

  const completedBlueprints: BlueprintSite[] = [];
  let maxStoresSeen = 0;

  for (let tick = 0; tick < ticks; tick += 1) {
    const isDusk = tick >= 300 && tick < 420;
    const fogIntensity = tick >= 450 && tick < 510 ? 0.5 : 0;

    errandBoard.step(dt, world, { allowAutonomousBuild: true });
    sceneRegister.step(dt, world, { isDusk, fogIntensity });

    const snap = errandBoard.getSnapshot();
    maxStoresSeen = Math.max(maxStoresSeen, snap.stores.length);
    assertBoardInvariants(snap);
    assertSceneInvariants(sceneRegister.getActiveScenes());

    // Drain any completed autonomous builds and materialize cottages in the world
    const justCompleted = errandBoard.drainCompletedBlueprints();
    for (const bp of justCompleted) {
      completedBlueprints.push(bp);
      if (bp.kind === "cottage") {
        world = applyVillageCommand(world, {
          type: "place_building",
          gx: bp.gx,
          gz: bp.gz,
          kind: "cottage",
          color: "ochre",
        });
        errandBoard.sync(world);
      }
      sceneRegister.triggerHousewarming(bp.gx, bp.gz, bp.proposer);
    }

    // Periodically re-evaluate Living Fabric and verify determinism + bounds
    if (tick % 30 === 0 || justCompleted.length > 0) {
      const planA = evaluateLivingFabric(world);
      const planB = evaluateLivingFabric(world);
      expect(planA).toEqual(planB);
      assertLivingFabricInvariants(planA);
    }
  }

  return {
    finalSnapshot: errandBoard.getSnapshot(),
    finalActiveScenes: sceneRegister.getActiveScenes(),
    finalFabric: evaluateLivingFabric(world),
    completedBlueprints,
    maxStoresSeen,
  };
}

describe("villageMotionTest — deterministic 600-tick simulation harness", () => {
  it("preserves all store, blueprint, scene cast, and living fabric invariants across 600 ticks", () => {
    const runA = runSimulationHarness(42, 600, 0.5);
    const runB = runSimulationHarness(42, 600, 0.5);

    expect(runA.maxStoresSeen).toBeGreaterThan(0);
    expect(runA.finalSnapshot.elapsed).toBeCloseTo(300, 5);
    expect(runA.completedBlueprints.length).toBeGreaterThan(0);

    // Full determinism across identical seeded runs
    expect(runA.finalSnapshot).toEqual(runB.finalSnapshot);
    expect(runA.finalActiveScenes).toEqual(runB.finalActiveScenes);
    expect(runA.finalFabric).toEqual(runB.finalFabric);
    expect(runA.completedBlueprints).toEqual(runB.completedBlueprints);
  });

  it("completes an end-to-end autonomous build -> housewarming and surfaces the housewarming note", () => {
    const seed = 7;
    const world = createStarterVillage("meadow_island", seed);
    const errandBoard = createErrandBoard(seed);
    const sceneRegister = createSceneRegister(seed);

    errandBoard.sync(world);

    let stakedBlueprint: BlueprintSite | null = null;
    let sawTimberHaul = false;
    let completedBlueprint: BlueprintSite | null = null;

    const dt = 0.5;
    for (let tick = 0; tick < 300; tick += 1) {
      errandBoard.step(dt, world, { allowAutonomousBuild: true });

      const snap = errandBoard.getSnapshot();
      assertBoardInvariants(snap);

      if (!stakedBlueprint && snap.blueprints.length > 0) {
        stakedBlueprint = { ...snap.blueprints[0]! };
      }

      for (const assignment of Object.values(snap.assignments)) {
        if (
          assignment &&
          assignment.kind === "autonomous_build" &&
          assignment.phase === "hauling"
        ) {
          sawTimberHaul = true;
        }
      }

      const drained = errandBoard.drainCompletedBlueprints();
      if (drained.length > 0) {
        completedBlueprint = drained[0]!;
        break;
      }
    }

    expect(stakedBlueprint).not.toBeNull();
    expect(sawTimberHaul).toBe(true);
    expect(completedBlueprint).not.toBeNull();
    expect(completedBlueprint!.completed).toBe(true);
    expect(completedBlueprint!.progress).toBe(1);

    const housewarming = sceneRegister.triggerHousewarming(
      completedBlueprint!.gx,
      completedBlueprint!.gz,
      completedBlueprint!.proposer
    );
    expect(housewarming).not.toBeNull();
    expect(housewarming!.kind).toBe("housewarming");
    expect(housewarming!.participants).toContain(completedBlueprint!.proposer);

    const note = sceneRegister.getActiveNote();
    expect(note).not.toBeNull();
    expect(note!.id).toBe(housewarming!.id);
    expect(note!.kind).toBe("housewarming");

    // Stepping the scene register advances the housewarming cleanly without cast conflicts
    sceneRegister.step(dt, world, { isDusk: false, fogIntensity: 0 });
    assertSceneInvariants(sceneRegister.getActiveScenes());
  });

  it("cleanly removes a mid-build blueprint and aborts targeting assignments on cancelBlueprintAt", () => {
    const seed = 19;
    const world = createStarterVillage("meadow_island", seed);
    const errandBoard = createErrandBoard(seed);

    errandBoard.sync(world);

    let targetBp: BlueprintSite | null = null;
    const dt = 0.5;

    // Step until a blueprint is staked and actively being built (hauling or working)
    for (let tick = 0; tick < 200; tick += 1) {
      errandBoard.step(dt, world, { allowAutonomousBuild: true });
      const snap = errandBoard.getSnapshot();
      assertBoardInvariants(snap);

      if (snap.blueprints.length > 0) {
        const bp = snap.blueprints[0]!;
        const hasActiveWorker = Object.values(snap.assignments).some(
          (a) => a?.blueprintId === bp.id
        );
        if (hasActiveWorker) {
          targetBp = { ...bp };
          // Advance halfway through the current phase
          errandBoard.step(dt, world, { allowAutonomousBuild: true });
          errandBoard.step(dt, world, { allowAutonomousBuild: true });
          break;
        }
      }
    }

    expect(targetBp).not.toBeNull();

    const cancelled = errandBoard.cancelBlueprintAt(targetBp!.gx, targetBp!.gz);
    expect(cancelled).toBe(true);

    const afterCancel = errandBoard.getSnapshot();
    assertBoardInvariants(afterCancel);

    // Blueprint must be gone
    expect(
      afterCancel.blueprints.some((bp) => bp.id === targetBp!.id)
    ).toBe(false);
    expect(
      afterCancel.blueprints.some(
        (bp) => bp.gx === targetBp!.gx && bp.gz === targetBp!.gz
      )
    ).toBe(false);

    // No assignment may remain stuck targeting the cancelled blueprint
    for (const assignment of Object.values(afterCancel.assignments)) {
      if (!assignment) continue;
      expect(assignment.blueprintId).not.toBe(targetBp!.id);
    }

    // Subsequent ticks remain clean and never complete the cancelled blueprint
    for (let tick = 0; tick < 20; tick += 1) {
      errandBoard.step(dt, world, { allowAutonomousBuild: false });
      assertBoardInvariants(errandBoard.getSnapshot());
    }
    const drained = errandBoard.drainCompletedBlueprints();
    expect(drained.some((bp) => bp.id === targetBp!.id)).toBe(false);
  });
});
