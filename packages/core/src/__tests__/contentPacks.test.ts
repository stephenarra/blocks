import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createRegistry } from "../registry";
import {
  ContentPackLibrary,
  ContentPackValidationError,
  createContentPackLibrary,
  isValidVersionRange,
  type ContentPackDomain,
  loadContentPack,
  parseContentPackJson,
  parseSemVer,
  satisfiesVersionRange,
  validateContentPack,
  validateContentPackDependencyGraph,
  VILLAGE_EXAMPLE_PACK,
  villageContentDomain,
  villageSettlementRegistry,
} from "../content";
import { stampRegistry } from "../stamps";

const testRegistry = createRegistry(
  [{ id: "builtin", value: "base" }],
  (item) => item.id,
  "builtin"
);

const testDomain = {
  id: "test",
  dataSchema: z
    .object({
      entries: z.array(z.object({ id: z.string(), value: z.string() })),
      failInstall: z.boolean().optional(),
    })
    .strict(),
  validate: (data: { entries: Array<{ id: string; value: string }> }) => {
    const ids = new Set<string>();
    return data.entries
      .filter((entry) => {
        if (ids.has(entry.id)) return true;
        ids.add(entry.id);
        return false;
      })
      .map((entry) => ({
        code: "domain_invalid" as const,
        message: `Duplicate ${entry.id}`,
        path: "data.entries",
      }));
  },
  install: (
    data: {
      entries: Array<{ id: string; value: string }>;
      failInstall?: boolean;
    },
    context: {
      scope: <T>(registry: typeof testRegistry) => ReturnType<typeof testRegistry.scope>;
    }
  ) => {
    const scoped = context.scope(testRegistry);
    for (const entry of data.entries) scoped.register(entry);
    if (data.failInstall) throw new Error("boom");
  },
} as const;

const makePack = (
  id: string,
  version = "1.0.0",
  deps?: Array<{ id: string; version: string; optional?: boolean }>
) => ({
  manifest: {
    schemaVersion: 1 as const,
    id,
    name: `Pack ${id}`,
    version,
    domain: "test",
    ...(deps ? { dependencies: deps } : {}),
  },
  data: { entries: [{ id: `${id}_entry`, value: id }] },
});

describe("registry scopes", () => {
  it("exposes scoped entries through the root registry and clears them atomically", () => {
    const registry = createRegistry(
      [{ id: "cube", label: "Base cube" }],
      (item) => item.id,
      "cube"
    );
    expect(registry.get("cube").label).toBe("Base cube");

    const scope = registry.scope("pack-a");
    scope.register({ id: "cone", label: "Pack cone" });
    scope.register({ id: "cube", label: "Pack cube" });

    expect(registry.has("cone")).toBe(true);
    expect(registry.get("cone").label).toBe("Pack cone");
    expect(registry.get("cube").label).toBe("Pack cube");
    expect(registry.keys()).toEqual(expect.arrayContaining(["cube", "cone"]));
    expect(scope.ownedKeys()).toEqual(expect.arrayContaining(["cube", "cone"]));
    expect(registry.activeScopes()).toContain("pack-a");

    const dispose = scope.register({ id: "cone", label: "Pack cone 2" });
    expect(registry.get("cone").label).toBe("Pack cone 2");
    dispose();
    expect(registry.get("cone").label).toBe("Pack cone");

    scope.clear();
    expect(registry.has("cone")).toBe(false);
    expect(registry.get("cone").label).toBe("Base cube");
    expect(registry.activeScopes()).not.toContain("pack-a");
  });

  it("keeps separate scope ownership and restores base entries after disposers", () => {
    const registry = createRegistry(
      [{ id: "cube", label: "Base cube" }],
      (item) => item.id,
      "cube"
    );
    const scopeA = registry.scope("a");
    const disposeBaseOverride = scopeA.register({ id: "cube", label: "A cube" });
    const scopeB = registry.scope("b");
    scopeB.register({ id: "cube", label: "B cube" });

    expect(registry.get("cube").label).toBe("B cube");
    scopeB.clear();
    expect(registry.get("cube").label).toBe("A cube");
    disposeBaseOverride();
    expect(registry.get("cube").label).toBe("Base cube");
    expect(scopeA.ownedKeys()).toEqual([]);
  });
});

describe("content pack version and dependency validation", () => {
  it("parses semantic versions and checks ranges", () => {
    expect(parseSemVer("1.2.3")).toMatchObject({ major: 1, minor: 2, patch: 3 });
    expect(parseSemVer("nope")).toBeNull();
    expect(isValidVersionRange("^1.2.0")).toBe(true);
    expect(isValidVersionRange("not-a-range")).toBe(false);
    expect(satisfiesVersionRange("1.4.0", "^1.2.0")).toBe(true);
    expect(satisfiesVersionRange("2.0.0", "^1.2.0")).toBe(false);
    expect(satisfiesVersionRange("0.2.9", "^0.2.3")).toBe(true);
    expect(satisfiesVersionRange("0.3.0", "^0.2.3")).toBe(false);
    expect(satisfiesVersionRange("1.2.9", "~1.2.3")).toBe(true);
    expect(satisfiesVersionRange("1.3.0", "~1.2.3")).toBe(false);
    expect(satisfiesVersionRange("1.5.0", ">=1.2.0 <2.0.0")).toBe(true);
    expect(satisfiesVersionRange("2.0.0", ">=1.2.0 <2.0.0")).toBe(false);
    expect(satisfiesVersionRange("1.0.0", "^0.5.0 || >=1.0.0")).toBe(true);
  });

  it("rejects unsupported schema versions and invalid manifests", () => {
    const raw = {
      manifest: {
        schemaVersion: 9,
        id: "future-pack",
        name: "Future",
        version: "1.0.0",
        domain: "test",
      },
      data: { entries: [] },
    };
    const result = validateContentPack(raw, { domain: testDomain as never });
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["unsupported_schema_version", "manifest_invalid"])
    );
  });

  it("validates required and optional dependencies without partial install", () => {
    const library = new ContentPackLibrary({ domains: [testDomain as never] });
    const dependent = makePack("dependent", "1.0.0", [
      { id: "base", version: "^1.0.0" },
      { id: "optional", version: "^1.0.0", optional: true },
    ]);

    const missing = library.validate(dependent);
    expect(missing.ok).toBe(false);
    expect(missing.issues.some((issue) => issue.code === "dependency_missing")).toBe(true);
    expect(library.has("dependent")).toBe(false);

    library.install(makePack("base", "1.2.0"));
    const incompatible = library.validate(makePack("bad", "1.0.0", [
      { id: "base", version: "^2.0.0" },
    ]));
    expect(incompatible.ok).toBe(false);
    expect(incompatible.issues.some((issue) => issue.code === "dependency_incompatible")).toBe(true);

    library.install(dependent);
    expect(library.has("dependent")).toBe(true);
    expect(() => library.uninstall("base")).toThrow(ContentPackValidationError);
    expect(library.has("base")).toBe(true);
    expect(() => library.uninstall("base", { force: true })).not.toThrow();
    expect(library.get("dependent")).toBeDefined();
  });

  it("detects dependency cycles in a pack set", () => {
    const issues = validateContentPackDependencyGraph([
      makePack("cycle_a", "1.0.0", [{ id: "cycle_b", version: "^1.0.0" }]),
      makePack("cycle_b", "1.0.0", [{ id: "cycle_a", version: "^1.0.0" }]),
    ]);
    expect(issues.some((issue) => issue.code === "dependency_cycle")).toBe(true);
  });

  it("rolls back scoped registrations when domain installation throws", () => {
    const library = createContentPackLibrary({ domains: [testDomain as never] });
    const raw = {
      manifest: {
        schemaVersion: 1,
        id: "exploding",
        name: "Exploding",
        version: "1.0.0",
        domain: "test",
      },
      data: {
        entries: [{ id: "ghost", value: "should-not-stay" }],
        failInstall: true,
      },
    };
    expect(() => library.install(raw)).toThrow(ContentPackValidationError);
    expect(testRegistry.has("ghost")).toBe(false);
    expect(library.has("exploding")).toBe(false);
  });

  it("loads packs from JSON as data and rejects malformed JSON", () => {
    const raw = makePack("json-pack");
    const loaded = parseContentPackJson(JSON.stringify(raw), {
      domain: testDomain as never,
    });
    expect(loaded.manifest.id).toBe("json-pack");
    expect(() =>
      parseContentPackJson("{ nope", { domain: testDomain as never })
    ).toThrow(ContentPackValidationError);
  });
});

describe("concrete Village content packs", () => {
  it("validates and installs the Village settlement pack into scoped registries", () => {
    const library = new ContentPackLibrary({
      domains: [villageContentDomain],
    });
    const installed = library.install(VILLAGE_EXAMPLE_PACK);
    expect(installed.manifest.id).toBe("village-meadow-tales");
    expect(villageSettlementRegistry.has("harvest_bend")).toBe(true);
    expect(villageSettlementRegistry.get("harvest_bend").label).toBe(
      "Harvest Bend"
    );
    expect(villageSettlementRegistry.get("starter_meadow").id).toBe(
      "starter_meadow"
    );

    library.uninstall("village-meadow-tales");
    expect(villageSettlementRegistry.has("harvest_bend")).toBe(false);
    expect(villageSettlementRegistry.get()).toBe(
      villageSettlementRegistry.items["starter_meadow"]
    );
  });

  it("rejects invalid Village settlement data before registering entries", () => {
    const bad = {
      manifest: {
        ...VILLAGE_EXAMPLE_PACK.manifest,
        id: "village-bad",
      },
      data: {
        settlements: [
          {
            ...VILLAGE_EXAMPLE_PACK.data.settlements[0]!,
            id: "bad_place",
            world: {
              ...VILLAGE_EXAMPLE_PACK.data.settlements[0]!.world,
              buildings: {
                town_center: {
                  id: "town_center",
                  gx: 8,
                  gz: 9,
                  kind: "town_center",
                  color: "terracotta",
                  floors: 2,
                  roofStyle: "gable",
                  rotation: 0,
                },
                duplicate: {
                  id: "different_id",
                  gx: 8,
                  gz: 9,
                  kind: "cottage",
                  color: "sage",
                  floors: 1,
                  roofStyle: "gable",
                  rotation: 0,
                },
              },
            },
          },
        ],
      },
    };
    const result = loadOrIssues(bad, villageContentDomain);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === "domain_invalid")).toBe(true);
    expect(villageSettlementRegistry.has("bad_place")).toBe(false);
  });

  it("supports replacing an installed pack and clearing its previous scope", () => {
    const library = new ContentPackLibrary({ domains: [villageContentDomain] });
    library.install(VILLAGE_EXAMPLE_PACK);
    const updated = {
      ...VILLAGE_EXAMPLE_PACK,
      manifest: { ...VILLAGE_EXAMPLE_PACK.manifest, version: "1.1.0" },
      data: {
        settlements: [
          {
            id: "harvest_bend",
            label: "Harvest Bend II",
            world: VILLAGE_EXAMPLE_PACK.data.settlements[0]!.world,
          },
        ],
      },
    };
    expect(() => library.install(updated)).toThrow(ContentPackValidationError);
    library.install(updated, { replace: true });
    expect(villageSettlementRegistry.get("harvest_bend").label).toBe(
      "Harvest Bend II"
    );
    expect(library.list()).toHaveLength(1);
    library.uninstall("village-meadow-tales");
    expect(villageSettlementRegistry.has("harvest_bend")).toBe(false);
  });
});

const loadOrIssues = (raw: unknown, domain: ContentPackDomain<any>) =>
  validateContentPack(raw, { domain });
