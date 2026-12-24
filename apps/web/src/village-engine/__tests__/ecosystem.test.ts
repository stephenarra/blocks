import { describe, expect, it } from "vitest";

import { parseVillageQuery } from "../query";

describe("village query", () => {
  it("parses the live village without layer toggles", () => {
    expect(parseVillageQuery("")).toMatchObject({ requested: true, seed: 42 });
    expect(parseVillageQuery("?ecosystem=0")).toMatchObject({
      requested: true,
    });
    expect(parseVillageQuery("?landscape=1&emergent=1")).toMatchObject({
      layout: "cliffside-harbor",
    });
  });
});