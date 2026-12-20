import { describe, expect, it } from "vitest";
import { createWorldSim, stepWorldSim } from "@blocks/core";

import { TILE_SIZE } from "../buildings";
import { createVillageLife } from "../life";
import { resolveWorld } from "../resolve";
import { createVillageWorld } from "../world";

const SEED = 42;
const SIM_SECONDS = 40;
const DT = 0.1;
const FRAMES = SIM_SECONDS / DT;
const WORLD_SIM_STEP_EVERY = 5; // 0.5 simulated seconds at dt = 0.1
const LIVENESS_WINDOW_SECONDS = 10;

function createSim() {
  return createWorldSim({
    seed: SEED,
    westSpecies: "otter",
    eastSpecies: "badger",
  });
}

function critterRoots(life: ReturnType<typeof createVillageLife>) {
  return life.group.children.filter((child) =>
    child.name.startsWith("critter-")
  );
}

function visibleCritterRoots(life: ReturnType<typeof createVillageLife>) {
  return critterRoots(life).filter((root) => root.visible);
}

function gridFromWorld(
  wx: number,
  wz: number,
  size: number
): { gx: number; gz: number } {
  const offset = ((size - 1) * TILE_SIZE) / 2;
  const gx = Math.round((wx + offset) / TILE_SIZE);
  const gz = Math.round((wz + offset) / TILE_SIZE);
  return {
    gx: Math.min(Math.max(gx, 0), size - 1),
    gz: Math.min(Math.max(gz, 0), size - 1),
  };
}

describe("village-engine 3D-to-WorldSim fidelity", () => {
  it("keeps visible critters off unbridged water and alive through 40 simulated seconds", () => {
    const world = createVillageWorld(SEED);
    const state = world.getState();
    const plan = resolveWorld(state);
    const bridgeKeys = new Set(
      plan.buildings
        .filter((building) => building.kind === "bridge")
        .map((building) => `${building.x},${building.z}`)
    );
    const life = createVillageLife(SEED);
    try {
      life.sync(state, plan);
      let sim = createSim();
      life.syncWorldSimAgents(sim);

      let elapsed = 0;
      const waterViolations: string[] = [];
      const displacement = new Map<string, number>();
      const previous = new Map<string, { x: number; z: number }>();

      for (let frame = 0; frame < FRAMES; frame += 1) {
        elapsed += DT;
        if ((frame + 1) % WORLD_SIM_STEP_EVERY === 0) {
          sim = stepWorldSim(sim, DT * WORLD_SIM_STEP_EVERY);
          life.syncWorldSimAgents(sim);
        }
        life.update(DT, elapsed, 0);

        const visible = visibleCritterRoots(life);
        for (const root of visible) {
          const { gx, gz } = gridFromWorld(
            root.position.x,
            root.position.z,
            state.size
          );
          const cell = state.terrain[gz]?.[gx];
          if (cell?.kind === "water" && !bridgeKeys.has(`${gx},${gz}`)) {
            waterViolations.push(
              `${root.name} on water cell (${gx},${gz}) at t=${elapsed.toFixed(1)}`
            );
          }
        }

        if (elapsed > SIM_SECONDS - LIVENESS_WINDOW_SECONDS - DT * 0.5) {
          for (const root of visible) {
            const prev = previous.get(root.name);
            if (prev) {
              const moved = Math.hypot(
                root.position.x - prev.x,
                root.position.z - prev.z
              );
              displacement.set(
                root.name,
                (displacement.get(root.name) ?? 0) + moved
              );
            }
            previous.set(root.name, {
              x: root.position.x,
              z: root.position.z,
            });
          }
        }
      }

      expect(waterViolations).toEqual([]);

      const visibleAtEnd = visibleCritterRoots(life);
      expect(visibleAtEnd.length).toBeGreaterThan(0);
      const avgDisplacement =
        visibleAtEnd.reduce(
          (sum, root) => sum + (displacement.get(root.name) ?? 0),
          0
        ) / visibleAtEnd.length;
      expect(avgDisplacement).toBeGreaterThan(0.5);
    } finally {
      life.dispose();
    }
  });

  it("spawns visible critter roots when WorldSim population grows and hides them when it shrinks", () => {
    const world = createVillageWorld(SEED);
    const state = world.getState();
    const plan = resolveWorld(state);
    const life = createVillageLife(SEED);
    try {
      life.sync(state, plan);
      expect(critterRoots(life)).toHaveLength(7);

      const grown = createWorldSim({
        seed: SEED,
        westSpecies: "otter",
        eastSpecies: "badger",
        agentsPerFaction: 6,
      });
      expect(grown.agents.length).toBe(12);
      life.syncWorldSimAgents(grown);
      const grownRoots = critterRoots(life);
      expect(grownRoots.length).toBe(12);
      expect(grownRoots.length).toBeLessThanOrEqual(16);
      expect(grownRoots.every((root) => root.visible)).toBe(true);

      const capped = createWorldSim({
        seed: SEED,
        westSpecies: "otter",
        eastSpecies: "badger",
        agentsPerFaction: 8,
      });
      life.syncWorldSimAgents(capped);
      const cappedRoots = critterRoots(life);
      expect(cappedRoots.length).toBeLessThanOrEqual(16);
      expect(cappedRoots.filter((root) => root.visible).length).toBe(
        Math.min(capped.agents.length, 16)
      );

      const shrunk = { ...capped, agents: capped.agents.slice(0, 4) };
      life.syncWorldSimAgents(shrunk);
      const shrunkRoots = critterRoots(life);
      expect(shrunkRoots.filter((root) => root.visible)).toHaveLength(4);
      for (let i = 0; i < shrunkRoots.length; i += 1) {
        expect(shrunkRoots[i]!.visible).toBe(i < 4);
      }
    } finally {
      life.dispose();
    }
  });
});
