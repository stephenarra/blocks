import { describe, expect, it } from "vitest";
import {
  createPolishSocketProps,
  createTradeBoatGroup,
  getTradeBoatDockOffset,
  getWearTintMultiplier,
  observeSiteEvolutionVisual,
  observeWorldBeatsVisual,
} from "../evolutionVisuals";

describe("evolutionVisuals", () => {
  it("computes clamped and NaN-safe wear tint multipliers", () => {
    expect(getWearTintMultiplier(0)).toBeCloseTo(1.0);
    expect(getWearTintMultiplier(1)).toBeCloseTo(0.82);
    expect(getWearTintMultiplier(0.5)).toBeCloseTo(0.91);
    expect(getWearTintMultiplier(-2)).toBeCloseTo(1.0);
    expect(getWearTintMultiplier(4)).toBeCloseTo(0.82);
    expect(getWearTintMultiplier(Number.NaN)).toBeCloseTo(1.0);
    expect(getWearTintMultiplier(Number.POSITIVE_INFINITY)).toBeCloseTo(1.0);
  });

  it("computes deterministic trade boat dock offsets along Z", () => {
    const away = getTradeBoatDockOffset("away", 0.5);
    expect(away.visible).toBe(false);

    const arrivingStart = getTradeBoatDockOffset("arriving", 0);
    const arrivingMid = getTradeBoatDockOffset("arriving", 0.5);
    const arrivingEnd = getTradeBoatDockOffset("arriving", 1);
    expect(arrivingStart.visible).toBe(true);
    expect(arrivingMid.z).toBeLessThan(arrivingStart.z);
    expect(arrivingEnd.z).toBeCloseTo(0);

    const docked = getTradeBoatDockOffset("docked", 0.4);
    expect(docked).toEqual({ x: 0, z: 0, visible: true });

    const departingStart = getTradeBoatDockOffset("departing", 0);
    const departingEnd = getTradeBoatDockOffset("departing", 1);
    expect(departingStart.visible).toBe(true);
    expect(departingStart.z).toBeCloseTo(0);
    expect(departingEnd.z).toBeGreaterThan(departingStart.z);
  });

  it("projects site evolution and world beats through runtime observers", () => {
    const site = observeSiteEvolutionVisual({
      activeAgeSeconds: 400,
      wear: 0.5,
      playerTouched: true,
    });
    expect(site.polishStage).toBe("thriving");
    expect(site.wearTintMultiplier).toBeCloseTo(0.91);

    const beats = observeWorldBeatsVisual(10);
    expect(beats.tradeBoatOffset.visible).toBe(beats.tradeBoat.phase !== "away");
  });

  it("builds cumulative polish socket groups and disposes cleanly", () => {
    const settled = createPolishSocketProps("settled");
    const established = createPolishSocketProps("established");
    const thriving = createPolishSocketProps("thriving");

    expect(settled.children.length).toBe(2);
    expect(established.children.length).toBe(4);
    expect(thriving.children.length).toBe(6);

    thriving.dispose();
    expect(thriving.children.length).toBe(0);
    settled.dispose();
    established.dispose();
  });

  it("creates, updates, and disposes the trade boat group", () => {
    const boat = createTradeBoatGroup();
    expect(boat.group.children.length).toBe(4);

    boat.update("away", 0);
    expect(boat.group.visible).toBe(false);

    boat.update("docked", 0.5);
    expect(boat.group.visible).toBe(true);
    expect(boat.group.position.z).toBeCloseTo(0);

    boat.dispose();
    expect(boat.group.children.length).toBe(0);
  });
});
