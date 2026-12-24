import { describe, expect, it } from "vitest";

import { parseVillageQuery } from "../query";

describe("parseVillageQuery", () => {
  it("treats plain /village as the live living village", () => {
    expect(parseVillageQuery("")).toMatchObject({
      requested: true,
      hudHidden: false,
      seed: 42,
      layout: "cliffside-harbor",
    });
    expect(parseVillageQuery("?studio=cottage")).toMatchObject({
      requested: true,
      hudHidden: false,
      seed: 42,
    });
    expect(parseVillageQuery("?unknown=0")).toMatchObject({
      requested: true,
    });
  });

  it("ignores legacy layer query parameters", () => {
    expect(parseVillageQuery("?ecosystem=0")).toMatchObject({
      requested: true,
      seed: 42,
    });
    expect(parseVillageQuery("?landscape=1&emergent=1")).toMatchObject({
      requested: true,
      layout: "cliffside-harbor",
    });
  });

  it("reads HUD-hidden + seed flags", () => {
    expect(parseVillageQuery("?hud=0&seed=42")).toMatchObject({
      requested: true,
      hudHidden: true,
      seed: 42,
    });
    expect(parseVillageQuery("?hideHud=1")).toMatchObject({
      requested: true,
      hudHidden: true,
      seed: 42,
    });
    expect(parseVillageQuery("?hudHidden=0&hud=0")).toMatchObject({
      requested: true,
      hudHidden: false,
    });
  });

  it("ignores invalid seeds", () => {
    expect(parseVillageQuery("?seed=abc").seed).toBeNull();
    expect(parseVillageQuery("?seed=-4").seed).toBeNull();
    expect(parseVillageQuery("?seed=0").seed).toBeNull();
  });

  it("falls back to the default layout for unknown or removed layouts", () => {
    expect(parseVillageQuery("?layout=harbor-bend")).toMatchObject({
      requested: true,
      layout: "cliffside-harbor",
    });
    expect(parseVillageQuery("?season=winter")).toMatchObject({
      seasonOverride: "winter",
    });
    expect(parseVillageQuery("?layout=atlantis&seed=42")).toMatchObject({
      requested: true,
      layout: "cliffside-harbor",
      seed: 42,
    });
  });
});