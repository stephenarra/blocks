import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_TOOL,
  INITIAL_TOOL_BY_DRAWER,
  LOOK_TOOL_HINT,
  VILLAGE_HUD_DRAWERS,
  VILLAGE_HUD_TOOLS,
  countVillageWalkingResidents,
  formatVillageClock,
  getVillageDrawer,
  getVillageTool,
  storybookVillageWorkLabel,
  villageResidentActivityLabel,
  villageSettlementActivityHeadline,
  villageActiveLayers,
  villageHudBuildingTowardLabel,
  villageToolDrawer,
} from "../villageHudModel";

describe("village HUD model", () => {
  it("starts in Look with Little City drawers and build palette tools", () => {
    expect(DEFAULT_VILLAGE_TOOL).toBe("look");
    expect(VILLAGE_HUD_DRAWERS.map((drawer) => drawer.label)).toEqual([
      "Build",
      "Ground",
      "Nature",
      "Tools",
    ]);
    expect(getVillageDrawer("build").tools).toEqual([
      "cottage",
      "garden",
      "store",
      "dock",
      "workshop",
      "bakery",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
    ]);
    expect(getVillageDrawer("ground").tools).toEqual([
      "road",
      "wall",
      "crossing",
    ]);
    expect(INITIAL_TOOL_BY_DRAWER).toMatchObject({
      build: "cottage",
      ground: "road",
      nature: "meadow",
      tools: "clear",
    });
    expect(villageToolDrawer("look")).toBeNull();
    expect(LOOK_TOOL_HINT.length).toBeGreaterThan(10);
  });

  it("keeps every tray tool in one drawer with touch-friendly hints", () => {
    for (const tool of VILLAGE_HUD_TOOLS) {
      expect(villageToolDrawer(tool.tool)).toBe(tool.drawer);
      expect(getVillageTool(tool.tool).label).toBe(tool.label);
      expect(tool.hint.length).toBeGreaterThan(8);
      expect(tool.title.length).toBeGreaterThan(8);
      expect(tool.hint).not.toMatch(/right-click/i);
      expect(tool.title).not.toMatch(/right-click/i);
    }
    expect(
      VILLAGE_HUD_DRAWERS.flatMap((drawer) => drawer.tools).sort()
    ).toEqual(VILLAGE_HUD_TOOLS.map((tool) => tool.tool).sort());
  });

  it("formats the clock as m:ss and lists only active layers", () => {
    expect(formatVillageClock(0)).toBe("0:00");
    expect(formatVillageClock(65.9)).toBe("1:05");
    expect(formatVillageClock(3600)).toBe("60:00");
    expect(formatVillageClock(Number.NaN)).toBe("0:00");
    expect(
      villageActiveLayers({
        ecosystem: true,
        landscape: false,
        emergent: true,
      })
    ).toEqual(["Ecosystem", "Emergent"]);
    expect(
      villageActiveLayers({
        ecosystem: false,
        landscape: false,
        emergent: false,
      })
    ).toEqual([]);
  });

  it("counts only moving residents for the ledger walking row", () => {
    expect(countVillageWalkingResidents([])).toBe(0);
    expect(
      countVillageWalkingResidents([
        { moving: true },
        { moving: false },
        { moving: true },
        {},
      ])
    ).toBe(2);
  });

  it("maps decision traces to short activity headlines", () => {
    expect(
      villageResidentActivityLabel({
        activity: "resting",
        taskKind: "idle",
        chosenReasonCode: "warm",
      })
    ).toBe("Warming at hearth");
    expect(
      villageSettlementActivityHeadline([
        {
          activity: "resting",
          taskKind: "idle",
          chosenReasonCode: "rest",
        },
        {
          activity: "working",
          taskKind: "work",
          chosenReasonCode: "produce",
        },
      ])
    ).toBe("Working");
  });

  it("uses storybook work copy instead of raw zero-percent labels", () => {
    expect(storybookVillageWorkLabel("New cottage", 0)).toBe(
      "Raising a cottage"
    );
    expect(storybookVillageWorkLabel("New cottage", 0)).not.toContain("0%");
    expect(storybookVillageWorkLabel("New garden", 0.42)).toBe(
      "Planting a garden · 42%"
    );
    expect(storybookVillageWorkLabel("New rope bridge", 0.5)).toBe(
      "Building a crossing · 50%"
    );
    expect(storybookVillageWorkLabel("New wall", null, true)).toBe(
      "Building a wall · waiting for hands"
    );
  });

  it("prioritizes selected projects and closed crossings in building-toward copy", () => {
    expect(
      villageHudBuildingTowardLabel({
        bridgeOpen: true,
        opportunities: [
          {
            label: "New cottage",
            selected: true,
            completed: false,
            progress: 0.25,
            demand: 2,
            demandThreshold: 3,
          },
        ],
        workSites: [],
      })
    ).toBe("Raising a cottage · 25%");
    expect(
      villageHudBuildingTowardLabel({
        bridgeOpen: false,
        opportunities: [],
        workSites: [],
      })
    ).toBe("Crossing closed · mending access");
  });

  it("surfaces blocked routes, housing pressure and gathering support", () => {
    expect(
      villageHudBuildingTowardLabel({
        bridgeOpen: true,
        opportunities: [],
        workSites: [
          {
            label: "New garden",
            active: false,
            waiting: true,
            progress: 0,
            blockedReason: "route disconnected",
          },
        ],
      })
    ).toBe("Route blocked · mending access");
    expect(
      villageHudBuildingTowardLabel({
        bridgeOpen: true,
        housingPressure: true,
        opportunities: [
          {
            label: "New cottage",
            selected: false,
            completed: false,
            progress: 0,
            demand: 0,
            demandThreshold: 2,
          },
        ],
        workSites: [],
      })
    ).toBe("Gathering support · raising a cottage");
    expect(
      villageHudBuildingTowardLabel({
        bridgeOpen: true,
        housingPressure: true,
        opportunities: [],
        workSites: [],
      })
    ).toBe("Homes full · making room");
    expect(
      villageHudBuildingTowardLabel({
        bridgeOpen: true,
        opportunities: [
          {
            label: "New rope bridge",
            selected: false,
            completed: false,
            progress: 0,
            demand: 2,
            demandThreshold: 3,
          },
        ],
        workSites: [],
      })
    ).toBe("Gathering support · building a crossing");
  });
});