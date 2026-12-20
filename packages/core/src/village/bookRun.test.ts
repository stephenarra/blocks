import { describe, expect, it } from "vitest";
import {
  BOOK_RUN_TITLES,
  BOOK_SEASON_MODIFIERS,
  BOOK_SEASON_MODIFIER_IDS,
  STORYBOOK_MOTIFS,
  VILLAGE_CHARACTER_IDS,
  applyVillageCommand,
  bindBookSummary,
  composeBookEpilogue,
  createBookRunConfig,
  createFoundingVillage,
  evaluateBookRunProgress,
  hasBrookBridgeCrossing,
  withStorybookEntry,
  type BookRunConfig,
  type BuildingEvolution,
  type VillageWorld,
} from "./index";

const founding = (): VillageWorld => createFoundingVillage(42);

const bridged = (): VillageWorld =>
  applyVillageCommand(founding(), {
    type: "draw_path",
    cells: [{ gx: 11, gz: 3 }],
  });

const withMarket = (world: VillageWorld): VillageWorld =>
  applyVillageCommand(world, {
    type: "place_building",
    id: "market_test",
    gx: 8,
    gz: 9,
    kind: "market",
    color: "ochre",
  });

const withPages = (world: VillageWorld, days: number): VillageWorld => {
  let next = world;
  for (let day = 1; day <= days; day += 1) {
    next = withStorybookEntry(next, {
      day,
      motif: "warm-hearth",
      lines: [`Day ${day} began.`, `Day ${day} ended.`],
      pigmentHex: "#913d28",
      stance: "balanced",
    });
  }
  return next;
};

const evolution = (
  branch: BuildingEvolution["branch"]
): BuildingEvolution => ({
  branch,
  formName:
    branch === "safety"
      ? "Walled Hall"
      : branch === "becoming"
        ? "Lantern Hall"
        : "Town Hall",
  fogShieldBonus: branch === "safety" ? 1.5 : 0,
  strangerDrawBonus: branch === "becoming" ? 1.5 : 0,
  bondBonus: 0.4,
  storyCue:
    branch === "safety"
      ? "Sheltered by stone and pine"
      : branch === "becoming"
        ? "Lit by a wayside lantern"
        : "Quiet ground waits for what the neighbour builds",
});

describe("book run configuration", () => {
  it("generates deterministic configs with defaults and storybook titles", () => {
    const config = createBookRunConfig(42);
    expect(createBookRunConfig(42)).toEqual(config);
    expect(config.seed).toBe(42);
    expect(config.bookNumber).toBe(1);
    expect(config.targetDays).toBe(5);
    expect(config.deepFogDay).toBe(5);
    expect(BOOK_RUN_TITLES).toContain(config.title);
    expect(BOOK_RUN_TITLES).toContain("The River Bend");
    expect(BOOK_RUN_TITLES).toContain("Lanterns Along the Reeds");
    expect(BOOK_RUN_TITLES).toContain("The Quiet Crossing");
    expect(BOOK_SEASON_MODIFIER_IDS).toContain(config.seasonId);
  });

  it("honours explicit book number, season and target length", () => {
    const config = createBookRunConfig(7, {
      bookNumber: 3,
      seasonId: "long_thaw",
      targetDays: 7,
    });
    expect(config.bookNumber).toBe(3);
    expect(config.seasonId).toBe("long_thaw");
    expect(config.targetDays).toBe(7);
    expect(config.deepFogDay).toBe(7);
    expect(BOOK_RUN_TITLES).toContain(config.title);
  });

  it("keeps negative and non-finite seeds deterministic and safe", () => {
    expect(createBookRunConfig(-9)).toEqual(createBookRunConfig(-9));
    expect(Number.isFinite(createBookRunConfig(Number.NaN).seed)).toBe(true);
    expect(createBookRunConfig(Number.NaN).targetDays).toBe(5);
  });

  it("defines three poetic season modifiers with numeric gameplay levers", () => {
    expect(BOOK_SEASON_MODIFIER_IDS).toEqual([
      "quiet_mist",
      "long_thaw",
      "lantern_gale",
    ]);
    for (const id of BOOK_SEASON_MODIFIER_IDS) {
      const modifier = BOOK_SEASON_MODIFIERS[id];
      expect(modifier.id).toBe(id);
      expect(modifier.name.length).toBeGreaterThan(3);
      expect(modifier.description.length).toBeGreaterThan(12);
      expect(modifier.description).not.toContain("\n");
      expect(modifier.fogRateMultiplier).toBeGreaterThan(0);
      expect(Number.isFinite(modifier.fogRateMultiplier)).toBe(true);
      expect(modifier.bridgeWarmthBonus).toBeGreaterThanOrEqual(0);
      expect(modifier.lanternReachBonus).toBeGreaterThanOrEqual(0);
    }
    expect(
      new Set(
        BOOK_SEASON_MODIFIER_IDS.map((id) => BOOK_SEASON_MODIFIERS[id].name)
      ).size
    ).toBe(3);
  });
});

describe("book run progress and wishes", () => {
  it("reads all seven cast wishes from the founding glade's real facts", () => {
    const config = createBookRunConfig(42);
    const progress = evaluateBookRunProgress(founding(), config);
    expect(progress.day).toBe(1);
    expect(progress.targetDays).toBe(5);
    expect(progress.isDeepFogNight).toBe(false);
    expect(progress.isComplete).toBe(false);
    expect(progress.season).toEqual(BOOK_SEASON_MODIFIERS[config.seasonId]);
    expect(progress.wishes).toHaveLength(7);
    expect(progress.wishes.map((wish) => wish.characterId)).toEqual(
      VILLAGE_CHARACTER_IDS
    );
    for (const wish of progress.wishes) {
      expect(wish.id.length).toBeGreaterThan(3);
      expect(wish.label.length).toBeGreaterThan(3);
      expect(wish.cue.length).toBeGreaterThan(8);
      expect(typeof wish.satisfied).toBe("boolean");
    }
    expect(progress.wishes.find((wish) => wish.characterId === "oren")?.satisfied).toBe(true);
    expect(progress.wishes.find((wish) => wish.characterId === "clara")?.satisfied).toBe(true);
    expect(progress.wishes.find((wish) => wish.characterId === "finch")?.satisfied).toBe(false);
    expect(progress.wishes.find((wish) => wish.characterId === "wren")?.satisfied).toBe(false);
    expect(progress.wishes.find((wish) => wish.characterId === "rook")?.satisfied).toBe(false);
    expect(progress.satisfiedWishCount).toBe(
      progress.wishes.filter((wish) => wish.satisfied).length
    );
  });

  it("turns the bridge, market and Rook wishes on from real world changes", () => {
    const config = createBookRunConfig(42);
    const bridgeWorld = bridged();
    expect(hasBrookBridgeCrossing(bridgeWorld)).toBe(true);
    const bridgedProgress = evaluateBookRunProgress(bridgeWorld, config);
    const bridgedWish = (id: string) =>
      bridgedProgress.wishes.find((wish) => wish.characterId === id);
    expect(bridgedWish("finch")?.satisfied).toBe(true);
    expect(bridgedWish("pip")?.satisfied).toBe(true);
    expect(bridgedWish("milo")?.satisfied).toBe(true);
    expect(bridgedWish("rook")?.satisfied).toBe(true);
    expect(bridgedWish("wren")?.satisfied).toBe(false);
    expect(bridgedProgress.satisfiedWishCount).toBeGreaterThan(2);

    const marketProgress = evaluateBookRunProgress(withMarket(founding()), config);
    expect(
      marketProgress.wishes.find((wish) => wish.characterId === "wren")
        ?.satisfied
    ).toBe(true);
  });

  it("respects explicit discovered cast ids for Rook's bloom", () => {
    const config = createBookRunConfig(42);
    const ink = evaluateBookRunProgress(founding(), config, [], []);
    expect(ink.wishes.find((wish) => wish.characterId === "rook")?.satisfied).toBe(false);

    const bloomed = evaluateBookRunProgress(founding(), config, [], ["rook"]);
    expect(bloomed.wishes.find((wish) => wish.characterId === "rook")?.satisfied).toBe(true);
    expect(bloomed.wishes.find((wish) => wish.characterId === "pip")?.satisfied).toBe(true);

    const explicitInkAcrossBridge = evaluateBookRunProgress(
      bridged(),
      config,
      [],
      []
    );
    expect(
      explicitInkAcrossBridge.wishes.find((wish) => wish.characterId === "rook")
        ?.satisfied
    ).toBe(false);
  });

  it("reports each season modifier from config", () => {
    for (const seasonId of BOOK_SEASON_MODIFIER_IDS) {
      const config = createBookRunConfig(42, { seasonId });
      expect(config.seasonId).toBe(seasonId);
      const progress = evaluateBookRunProgress(founding(), config);
      expect(progress.season.id).toBe(seasonId);
      expect(progress.season.name).toBe(BOOK_SEASON_MODIFIERS[seasonId].name);
    }
  });

  it("detects deep fog night and completion from storybook days", () => {
    const config = createBookRunConfig(42);
    const dayFour = evaluateBookRunProgress(withPages(founding(), 4), config);
    expect(dayFour.day).toBe(4);
    expect(dayFour.isDeepFogNight).toBe(false);
    expect(dayFour.isComplete).toBe(false);

    const dayFive = evaluateBookRunProgress(withPages(founding(), 5), config);
    expect(dayFive.day).toBe(5);
    expect(dayFive.isDeepFogNight).toBe(true);
    expect(dayFive.isComplete).toBe(true);

    const customConfig: BookRunConfig = {
      ...config,
      targetDays: 3,
      deepFogDay: 2,
    };
    const customProgress = evaluateBookRunProgress(
      withPages(founding(), 2),
      customConfig
    );
    expect(customProgress.day).toBe(2);
    expect(customProgress.isDeepFogNight).toBe(true);
    expect(customProgress.isComplete).toBe(false);
    expect(
      evaluateBookRunProgress(withPages(founding(), 4), customConfig).isComplete
    ).toBe(true);
  });

  it("computes balance from explicit evolutions or the live world when omitted", () => {
    const config = createBookRunConfig(42);
    expect(
      evaluateBookRunProgress(founding(), config, [evolution("safety")]).balance
        .stance
    ).toBe("safety");
    expect(
      evaluateBookRunProgress(founding(), config, [evolution("becoming")])
        .balance.stance
    ).toBe("becoming");
    expect(evaluateBookRunProgress(founding(), config, []).balance.stance).toBe(
      "balanced"
    );
    expect(evaluateBookRunProgress(founding(), config).balance.stance).toBe(
      "balanced"
    );
  });
});

describe("book epilogues", () => {
  it("branches safety, balanced and becoming while naming the whole cast", () => {
    const config = createBookRunConfig(42);
    const safety = composeBookEpilogue(founding(), config, [evolution("safety")]);
    const balanced = composeBookEpilogue(founding(), config, []);
    const becoming = composeBookEpilogue(bridged(), config, [
      evolution("becoming"),
    ]);

    expect(safety.stance).toBe("safety");
    expect(balanced.stance).toBe("balanced");
    expect(becoming.stance).toBe("becoming");
    expect(new Set([safety.heading, balanced.heading, becoming.heading]).size).toBe(3);
    expect(new Set([safety.lines.join(" "), balanced.lines.join(" "), becoming.lines.join(" ")]).size).toBe(3);

    for (const epilogue of [safety, balanced, becoming]) {
      expect(epilogue.title).toBe(config.title);
      expect(STORYBOOK_MOTIFS).toContain(epilogue.motif);
      expect(epilogue.lines).toHaveLength(3);
      for (const line of epilogue.lines) {
        expect(line.length).toBeGreaterThan(20);
      }
      const copy = epilogue.lines.join(" ");
      expect(copy).toContain("Bramwell");
      expect(copy).toContain("Milo and Wren");
      expect(copy).toContain("Rook");
      expect(epilogue.castNote).toContain("Oren");
      expect(epilogue.castNote).toContain("Milo");
      expect(epilogue.castNote).toContain("Rook");
      expect(epilogue.seasonLabel).toBe(
        BOOK_SEASON_MODIFIERS[config.seasonId].name
      );
    }
  });

  it("acknowledges whether Rook bloomed into color or remained in the ink", () => {
    const config = createBookRunConfig(42);
    const unbloomed = composeBookEpilogue(founding(), config, []);
    expect(unbloomed.lines.join(" ")).toMatch(/remains in the sepia ink/i);
    expect(unbloomed.castNote).toMatch(/sepia-ink/i);

    const bloomedByWorld = composeBookEpilogue(bridged(), config, [
      evolution("becoming"),
    ]);
    expect(bloomedByWorld.lines.join(" ")).toMatch(/bloomed/i);
    expect(bloomedByWorld.lines.join(" ")).toMatch(/color/i);
    expect(bloomedByWorld.castNote).toMatch(/watercolor/i);

    const bloomedByIds = composeBookEpilogue(founding(), config, [], ["rook"]);
    expect(bloomedByIds.lines.join(" ")).toMatch(/bloomed/i);
    expect(bloomedByIds.castNote).toContain("Rook");
  });
});

describe("bound book summaries", () => {
  it("binds a completed book deterministically for the shelf", () => {
    const config = createBookRunConfig(42, { bookNumber: 2, targetDays: 4 });
    const epilogue = composeBookEpilogue(founding(), config, []);
    const bound = bindBookSummary(config, epilogue, 4);
    const again = bindBookSummary(config, epilogue, 4);
    expect(bound).toEqual(again);
    expect(bound.id).toContain(String(config.bookNumber));
    expect(bound.id).toContain(String(config.seed));
    expect(bound.title).toBe(epilogue.title);
    expect(bound.bookNumber).toBe(2);
    expect(bound.seed).toBe(config.seed);
    expect(bound.seasonId).toBe(config.seasonId);
    expect(bound.seasonLabel).toBe(epilogue.seasonLabel);
    expect(bound.targetDays).toBe(4);
    expect(bound.daysPlayed).toBe(4);
    expect(bound.stance).toBe(epilogue.stance);
    expect(bound.motif).toBe(epilogue.motif);
    expect(bound.heading).toBe(epilogue.heading);
    expect(bound.castNote).toBe(epilogue.castNote);
    expect(bound.lines).toEqual(epilogue.lines);
    expect(bound.lines).not.toBe(epilogue.lines);
  });

  it("sanitizes invalid day counts and season ids", () => {
    const config = createBookRunConfig(42);
    const epilogue = composeBookEpilogue(founding(), config, []);
    expect(bindBookSummary(config, epilogue, Number.NaN).daysPlayed).toBe(5);
    const odd = {
      ...config,
      seasonId: "unknown" as BookRunConfig["seasonId"],
    };
    expect(bindBookSummary(odd, epilogue, 2).seasonId).toBe("quiet_mist");
  });
});
