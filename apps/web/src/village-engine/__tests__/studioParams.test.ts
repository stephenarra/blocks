import { describe, expect, it } from "vitest";

import {
  DEFAULT_STUDIO_QUERY_PARAMS,
  parseStudioCrateParams,
  parseStudioParams,
  parseStudioWorkshopParams,
} from "../studio/studioParams";

describe("studio capture URL params", () => {
  it("returns the studio defaults for an empty query", () => {
    expect(parseStudioParams("")).toEqual(DEFAULT_STUDIO_QUERY_PARAMS);
    expect(parseStudioParams("?foo=bar")).toEqual(DEFAULT_STUDIO_QUERY_PARAMS);
  });

  it("parses studio, dusk, state, anim, prop, and accessory", () => {
    expect(
      parseStudioParams(
        "?studio=fox&dusk=1&state=ruined&anim=carry&prop=lantern&accessory=satchel"
      )
    ).toEqual({
      studio: "fox",
      dusk: true,
      state: "ruined",
      anim: "carry",
      prop: "lantern",
      accessory: "satchel",
      procedural: { seed: 42, palette: 0, tier: "cottage", tradeTier: 2 },
    });

    expect(parseStudioParams("?studio=cottage&state=burning").studio).toBe(
      "cottage"
    );
    expect(parseStudioParams("?studio=cottage&state=burning").state).toBe(
      "burning"
    );
    expect(parseStudioParams("?studio=rabbit&dusk=true").dusk).toBe(true);
    // Hero Cottage defaults to the jettied lodge tier, but its Studio tier
    // selector can preview the single-storey cottage or inn.
    expect(parseStudioParams("?studio=cottage").procedural.tier).toBe("lodge");
    expect(parseStudioParams("?studio=cottage&tier=cottage").procedural.tier).toBe(
      "cottage"
    );
    expect(
      parseStudioParams("?studio=cottage&housing=inn").procedural.tier
    ).toBe("inn");
  });

  it("parses procedural seed, palette, and housing tier", () => {
    expect(
      parseStudioParams("?studio=workshop&seed=17&palette=4&tier=inn")
        .procedural
    ).toEqual({ seed: 17, palette: 4, tier: "inn", tradeTier: 2 });
    expect(parseStudioParams("?studio=mill&housing=lodge").procedural.tier).toBe(
      "lodge"
    );
    expect(parseStudioParams("?studio=mill&seed=-3&palette=NaN").procedural).toEqual(
      { seed: 0, palette: 0, tier: "cottage", tradeTier: 2 }
    );
    expect(
      parseStudioParams("?studio=bakery&tradeTier=1").procedural.tradeTier
    ).toBe(1);
    expect(
      parseStudioParams("?studio=bakery&tradeTier=3").procedural.tradeTier
    ).toBe(3);
    expect(
      parseStudioParams("?studio=bakery&tradeTier=9").procedural.tradeTier
    ).toBe(2);
  });

  it("falls back to defaults for invalid values", () => {
    const parsed = parseStudioParams(
      "?studio=not-a-real-asset&dusk=maybe&state=melted&anim=fly&prop=axe&accessory=crown"
    );
    expect(parsed).toEqual({
      studio: "cottage",
      dusk: false,
      state: "complete",
      anim: "idle",
      prop: "basket",
      accessory: "none",
      procedural: { seed: 42, palette: 0, tier: "lodge", tradeTier: 2 },
    });

    // Empty studio param means normal sandbox mode, not studio mode.
    expect(parseStudioParams("?studio=").studio).toBeNull();
  });
});

describe("studio animation-workshop URL params", () => {
  it("returns workshop defaults for empty or invalid values", () => {
    expect(parseStudioWorkshopParams("")).toEqual({
      controls: {
        playing: true,
        speed: 1,
        weight: 0.25,
        gazeX: 0,
        gazeY: 0,
        propLift: 0,
        contact: true,
      },
      gesture: "none",
    });
    expect(
      parseStudioWorkshopParams(
        "?playing=maybe&speed=NaN&weight=abc&gazeX=&gazeY=oops&propLift=bad&contact=nope&gesture=moonwalk"
      )
    ).toEqual({
      controls: {
        playing: true,
        speed: 1,
        weight: 0.25,
        gazeX: 0,
        gazeY: 0,
        propLift: 0,
        contact: true,
      },
      gesture: "none",
    });
  });

  it("parses and clamps workshop capture controls without changing existing params", () => {
    const parsed = parseStudioWorkshopParams(
      "?playing=0&speed=1.5&weight=0.8&gazeX=-0.5&gazeY=0.25&propLift=0.75&gesture=tug&contact=false"
    );
    expect(parsed).toEqual({
      controls: {
        playing: false,
        speed: 1.5,
        weight: 0.8,
        gazeX: -0.5,
        gazeY: 0.25,
        propLift: 0.75,
        contact: false,
      },
      gesture: "tug",
    });
    expect(parseStudioWorkshopParams("?speed=99&weight=-1&gazeX=4&lift=2").controls)
      .toEqual({
        playing: true,
        speed: 2,
        weight: 0,
        gazeX: 1,
        gazeY: 0,
        propLift: 1,
        contact: true,
      });
    // Existing studio capture parsing keeps its exact shape.
    expect(
      parseStudioParams("?studio=rabbit&anim=carry&prop=lantern")
    ).toEqual({
      studio: "rabbit",
      dusk: false,
      state: "complete",
      anim: "carry",
      prop: "lantern",
      accessory: "none",
      procedural: { seed: 42, palette: 0, tier: "cottage", tradeTier: 2 },
    });
  });
});

describe("studio crate exercise URL params", () => {
  it("parses exercise activation and timeline freeze seconds", () => {
    expect(parseStudioCrateParams("")).toEqual({
      crateExercise: false,
      crateTime: null,
    });
    expect(parseStudioCrateParams("?exercise=crate&exerciseTime=2.8")).toEqual({
      crateExercise: true,
      crateTime: 2.8,
    });
    expect(parseStudioCrateParams("?exercise=1&crateT=10.5")).toEqual({
      crateExercise: true,
      crateTime: 10.5,
    });
    expect(parseStudioCrateParams("?crate=true&crateTime=-3")).toEqual({
      crateExercise: true,
      crateTime: 0,
    });
    expect(
      parseStudioCrateParams("?exercise=no&exerciseTime=NaN&crateTime=bad")
    ).toEqual({
      crateExercise: false,
      crateTime: null,
    });
  });

  it("leaves the existing workshop param contract untouched", () => {
    expect(
      parseStudioWorkshopParams("?exercise=crate&exerciseTime=2.8")
    ).toEqual({
      controls: {
        playing: true,
        speed: 1,
        weight: 0.25,
        gazeX: 0,
        gazeY: 0,
        propLift: 0,
        contact: true,
      },
      gesture: "none",
    });
  });
});
