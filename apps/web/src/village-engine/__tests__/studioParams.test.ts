import { describe, expect, it } from "vitest";

import {
  DEFAULT_STUDIO_QUERY_PARAMS,
  parseStudioParams,
} from "../studioParams";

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
    });

    expect(parseStudioParams("?studio=cottage&state=burning").studio).toBe(
      "cottage"
    );
    expect(parseStudioParams("?studio=cottage&state=burning").state).toBe(
      "burning"
    );
    expect(parseStudioParams("?studio=rabbit&dusk=true").dusk).toBe(true);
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
    });

    // Empty studio param means normal sandbox mode, not studio mode.
    expect(parseStudioParams("?studio=").studio).toBeNull();
  });
});
