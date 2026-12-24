import { describe, expect, it } from "vitest";

import {
  VILLAGE_CAMERA_FOCUS_LIST,
  computeFocusFitDistance,
  isCompactVillageViewport,
  isVillageCameraFocus,
  resolveCameraFocusPreset,
  resolveCameraFocusSpec,
  resolveViewOffsetY,
  resolveVillagePixelRatio,
  resolveVillageViewInsets,
} from "../cameraFocus";

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

describe("village camera focus presets", () => {
  it("exposes only the overview camera button", () => {
    expect(VILLAGE_CAMERA_FOCUS_LIST.map((option) => option.id)).toEqual([
      "overview",
    ]);
    expect(isVillageCameraFocus("overview")).toBe(true);
    expect(isVillageCameraFocus("other")).toBe(false);
    for (const option of VILLAGE_CAMERA_FOCUS_LIST) {
      expect(option.label.length).toBeGreaterThan(0);
      expect(option.ariaLabel).toContain(option.label.split(" ")[0]!);
      expect(option.hint.length).toBeGreaterThan(10);
    }
  });

  it("frames the island overview on desktop and phone", () => {
    const spec = resolveCameraFocusSpec("overview");
    expect(spec.targetX).toBe(0);
    expect(spec.targetZ).toBeGreaterThan(0);
    expect(spec.spanWidth).toBeGreaterThan(spec.spanHeight);

    for (const viewport of [DESKTOP, PHONE]) {
      const overview = resolveCameraFocusPreset("overview", viewport);
      expect(overview.focus).toBe("overview");
      expect(overview.distance).toBeGreaterThan(0);
      expect(Number.isFinite(overview.distance)).toBe(true);
    }
  });

  it("turns portrait overviews toward the front axis so the island fits", () => {
    const desktop = resolveCameraFocusPreset("overview", DESKTOP);
    const phone = resolveCameraFocusPreset("overview", PHONE);
    expect(desktop.yaw).toBeCloseTo(0.62, 5);
    expect(phone.yaw).toBeCloseTo(0.28, 5);
    expect(phone.pitch).toBeCloseTo(0.68, 5);
    expect(phone.distance).toBeGreaterThan(desktop.distance);
  });
});

describe("village viewport framing", () => {
  it("reserves HUD bands on phone and shifts the optical center between them", () => {
    expect(isCompactVillageViewport(390)).toBe(true);
    expect(isCompactVillageViewport(1280)).toBe(false);
    const desktop = resolveVillageViewInsets(1280, 800);
    const phone = resolveVillageViewInsets(390, 844);
    expect(phone.top).toBeGreaterThanOrEqual(118);
    expect(desktop.top).toBeGreaterThanOrEqual(118);
    expect(phone.bottom).toBeGreaterThanOrEqual(132);
    expect(desktop.bottom).toBeGreaterThanOrEqual(136);
    expect(phone.top + phone.bottom).toBeLessThan(844 * 0.5);
    expect(desktop.top + desktop.bottom).toBeLessThan(800 * 0.5);
    expect(resolveViewOffsetY(phone)).toBeGreaterThan(0);
    expect(resolveViewOffsetY(desktop)).toBeGreaterThan(0);
  });

  it("caps mobile pixel ratio and enforces a pixel budget", () => {
    const compactPhone = resolveVillagePixelRatio(3, 390, 844, true);
    expect(compactPhone).toBeLessThanOrEqual(1.5);
    expect(compactPhone).toBeGreaterThanOrEqual(1);
    const desktop = resolveVillagePixelRatio(3, 1280, 800, false);
    expect(desktop).toBeLessThanOrEqual(2);
    expect(desktop).toBeGreaterThan(1);
    expect(resolveVillagePixelRatio(2, 400, 300, true)).toBe(1.5);
    expect(resolveVillagePixelRatio(1, 390, 844, true)).toBe(1);
    // Malformed inputs fall back to safe 1x behavior.
    expect(resolveVillagePixelRatio(Number.NaN, 0, 0, true)).toBe(1);
  });

  it("computes focus distances that respect HUD insets and aspect", () => {
    const insets = resolveVillageViewInsets(390, 844);
    const distance = computeFocusFitDistance(3.2, 3.0, PHONE, insets, 38);
    expect(distance).toBeGreaterThan(0);
    const wider = computeFocusFitDistance(6.4, 3.0, PHONE, insets, 38);
    expect(wider).toBeGreaterThan(distance);
    const tallInsets = { ...insets, bottom: 500 };
    const shorter = computeFocusFitDistance(3.2, 3.0, PHONE, tallInsets, 38);
    expect(shorter).toBeGreaterThan(distance);
  });
});
