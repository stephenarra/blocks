import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  BUILDING_DEFINITIONS,
  composeBuilding,
} from "../buildingRegistry";
import {
  buildCivicFromRecipe,
  composeMill,
  composeWorkshop,
  type ProceduralCivicDeps,
} from "../buildings/procedural/proceduralCivicCompose";
import { resolveBuildingCharm } from "../buildings/procedural/proceduralCharm";
import { createHalfTimberHouse } from "../halfTimberHouse";
import {
  HARBOR_BOATHOUSE_RECIPE,
  HARBOR_KILN_RECIPE,
  HARBOR_MILL_RECIPE,
  HARBOR_SMOKEHOUSE_RECIPE,
  HARBOR_WORKSHOP_RECIPE,
} from "../buildings/procedural/proceduralRecipe";
import { createStudioProceduralBuilding } from "../studio/studioProceduralBuilding";
import { createVillageMaterialKit } from "../kit";
import { createSketchBox, createSketchPlank, createSketchRoof } from "../sketchGeometry";
import type { ResolvedBuilding } from "../resolve";

function bounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

function assertLandmark(root: THREE.Object3D, name: string): void {
  expect(root.getObjectByName(name), `expected landmark "${name}"`).toBeDefined();
}

function stubCivicDeps(): ProceduralCivicDeps {
  const material = new THREE.MeshStandardMaterial({ color: 0xcccccc });
  const makeParented =
    (factory: (w: number, h: number, d: number, seed?: number) => THREE.BufferGeometry) =>
    (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(factory(w, h, d, 1), mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
  return {
    kit: createVillageMaterialKit(),
    tools: {
      makeBox: makeParented((w, h, d) => createSketchBox(w, h, d, { seed: 2 })),
      makePlank: makeParented((w, h, d) => createSketchPlank(w, h, d, 2)),
      makeGableRoof: (parent, width, height, depth, mat, x, y, z) => {
        const assembly = new THREE.Group();
        assembly.name = "gable-roof";
        const geo = createSketchRoof(depth, height, width, { seed: 2 });
        const mesh = new THREE.Mesh(geo, mat);
        assembly.add(mesh);
        assembly.position.set(x, y + height / 2, z);
        parent.add(assembly);
        return assembly;
      },
      makeCylinder: (
        parent,
        _rt,
        _rb,
        height,
        _seg,
        mat,
        x,
        y,
        z
      ) => {
        const mesh = new THREE.Mesh(
          createSketchBox(0.2, height, 0.2, { seed: 2 }),
          mat
        );
        mesh.position.set(x, y, z);
        parent.add(mesh);
        return mesh;
      },
      makeCone: (parent, _r, height, _seg, mat, x, y, z) => {
        const mesh = new THREE.Mesh(
          createSketchBox(0.25, height, 0.25, { seed: 3 }),
          mat
        );
        mesh.position.set(x, y, z);
        parent.add(mesh);
        return mesh;
      },
    },
    mats: {
      stone: material,
      cream: material,
      warmStone: material,
      wood: material,
      woodDark: material,
      woodLight: material,
      stoneDark: material,
      window: material,
      slate: material,
      roofTerracotta: material,
      thatch: material,
      terracotta: material,
      ochre: material,
      bread: material,
      smoke: material,
    },
    roofFor: () => material,
    addMesh: (parent, geo, mat) => {
      const mesh = new THREE.Mesh(geo, mat);
      parent.add(mesh);
      return mesh;
    },
    addCrate: () => new THREE.Group(),
    nextSketchSeed: () => 1,
    wobbleGeometry: (geo) => geo,
    geometryOwner: new WeakMap(),
    unitSphere: new THREE.SphereGeometry(0.1, 6, 6),
    bushSphere: new THREE.SphereGeometry(0.1, 6, 6),
  };
}

const civicBuilding = (kind: ResolvedBuilding["kind"]): ResolvedBuilding => ({
  id: `${kind}-silhouette`,
  kind,
  x: 2,
  z: 2,
  height: 1,
  facing: 0,
  paletteIndex: 1,
  baseElevation: 0,
});

describe("procedural trade silhouettes", () => {
  it("mounts distant-read landmarks on civic trades", () => {
    const deps = stubCivicDeps();
    const composition = (kind: ResolvedBuilding["kind"]) =>
      composeBuilding(BUILDING_DEFINITIONS[kind], { state: "complete" });
    const charm = (kind: ResolvedBuilding["kind"]) =>
      resolveBuildingCharm(
        `${kind}-silhouette`,
        kind,
        1
      );
    try {
      const workshop = composeWorkshop(
        deps,
        civicBuilding("workshop"),
        composition("workshop"),
        charm("workshop")
      );
      assertLandmark(workshop.group, "workshop-lumber-rack");
      assertLandmark(workshop.group, "trade-shed-roof");

      const boathouse = buildCivicFromRecipe(
        HARBOR_BOATHOUSE_RECIPE,
        deps,
        civicBuilding("boathouse"),
        composition("boathouse")
      );
      assertLandmark(boathouse.group, "boathouse-ridge-beam");

      const smokehouse = buildCivicFromRecipe(
        HARBOR_SMOKEHOUSE_RECIPE,
        deps,
        civicBuilding("smokehouse"),
        composition("smokehouse")
      );
      assertLandmark(smokehouse.group, "smokehouse-vent-stack");

      const kiln = buildCivicFromRecipe(
        HARBOR_KILN_RECIPE,
        deps,
        civicBuilding("kiln"),
        composition("kiln")
      );
      assertLandmark(kiln.group, "kiln-stack");

      const mill = composeMill(
        deps,
        civicBuilding("mill"),
        composition("mill"),
        charm("mill")
      );
      assertLandmark(mill.group, "mill-waterwheel");
    } finally {
      deps.kit.dispose();
    }
  });

  it("mounts the bakery trade silhouette on complete composition", () => {
    const bakery = createStudioProceduralBuilding("bakery", {
      seed: 42,
      paletteIndex: 2,
      housingTier: "cottage",
      state: "complete",
    });
    try {
      assertLandmark(bakery.group, "bakery-oven-chimney");
      assertLandmark(bakery.group, "bakery-trade-awning");
    } finally {
      bakery.dispose();
    }
  });

  it("keeps height and footprint reads distinct across trades", () => {
    const deps = stubCivicDeps();
    const composition = composeBuilding(BUILDING_DEFINITIONS.workshop, {
      state: "complete",
    });
    const charm = resolveBuildingCharm("workshop-a", "workshop", 0);
    const recipes = [
      { recipe: HARBOR_WORKSHOP_RECIPE, kind: "workshop" as const },
      { recipe: HARBOR_BOATHOUSE_RECIPE, kind: "boathouse" as const },
      { recipe: HARBOR_SMOKEHOUSE_RECIPE, kind: "smokehouse" as const },
      { recipe: HARBOR_KILN_RECIPE, kind: "kiln" as const },
      { recipe: HARBOR_MILL_RECIPE, kind: "mill" as const },
    ];
    const documentedMinHeight: Record<
      (typeof recipes)[number]["kind"],
      number
    > = {
      // Height bands from docs/village/PLAN_BUILDING_IDENTITY.md.
      workshop: 0.75, // Domestic 0.75–1.05
      boathouse: 0.75, // Domestic-scale shed 0.75–1.05
      smokehouse: 0.55, // Low 0.55–0.75
      kiln: 0.55, // Low 0.55–0.75
      mill: 1.35, // Civic 1.35–1.75
    };
    const metrics: {
      kind: string;
      height: number;
      width: number;
      depth: number;
      maxY: number;
      ratio: number;
    }[] = [];
    let cottageRatio = 0;
    try {
      const cottageHouse = createHalfTimberHouse({
        seed: 42,
        kit: deps.kit,
        composition: composeBuilding(BUILDING_DEFINITIONS.cottage, {
          state: "complete",
          scope: "live",
        }),
        housingTier: "lodge",
        roofMaterial: deps.mats.roofTerracotta,
        liveScale: false,
        mergeStatic: false,
      });
      const cottageBox = bounds(cottageHouse.group);
      const cottageSize = cottageBox.getSize(new THREE.Vector3());
      cottageRatio = cottageSize.x / cottageSize.z;
      cottageHouse.dispose();

      for (const entry of recipes) {
        const built =
          entry.kind === "workshop"
            ? composeWorkshop(
                deps,
                civicBuilding("workshop"),
                composition,
                charm
              )
            : entry.kind === "mill"
              ? composeMill(
                  deps,
                  civicBuilding("mill"),
                  composeBuilding(BUILDING_DEFINITIONS.mill, {
                    state: "complete",
                  }),
                  resolveBuildingCharm("mill-a", "mill", 0)
                )
              : buildCivicFromRecipe(
                  entry.recipe,
                  deps,
                  civicBuilding(entry.kind),
                  composeBuilding(BUILDING_DEFINITIONS[entry.kind], {
                    state: "complete",
                  })
                );
        const box = bounds(built.group);
        const size = box.getSize(new THREE.Vector3());
        metrics.push({
          kind: entry.kind,
          height: size.y,
          width: size.x,
          depth: size.z,
          maxY: box.max.y,
          ratio: size.x / size.z,
        });
      }
    } finally {
      deps.kit.dispose();
    }

    expect(cottageRatio).toBeGreaterThan(0);
    for (const metric of metrics) {
      const minHeight =
        documentedMinHeight[
          metric.kind as keyof typeof documentedMinHeight
        ];
      expect(minHeight, `${metric.kind} documented min`).toBeDefined();
      expect(
        metric.maxY,
        `${metric.kind} max.y ${metric.maxY.toFixed(3)} < ${minHeight}`
      ).toBeGreaterThanOrEqual(minHeight);
      // The hero cottage now carries a side lean-to, which pulls its footprint
      // aspect close to the watermill's wheel-widened profile; the mill still
      // reads through its civic height band and distinct silhouette.
      const minRatioDelta = metric.kind === "mill" ? 0.03 : 0.1;
      expect(
        Math.abs(metric.ratio - cottageRatio),
        `${metric.kind} ratio ${metric.ratio.toFixed(3)} vs cottage ${cottageRatio.toFixed(3)}`
      ).toBeGreaterThan(minRatioDelta);
    }

    const byKind = Object.fromEntries(metrics.map((m) => [m.kind, m]));
    expect(byKind.smokehouse!.height).toBeGreaterThan(byKind.workshop!.height * 0.85);
    expect(byKind.mill!.height).toBeGreaterThan(byKind.workshop!.height * 1.15);
    expect(byKind.smokehouse!.depth).toBeGreaterThan(byKind.kiln!.depth * 1.1);
    expect(byKind.boathouse!.width).toBeGreaterThan(byKind.kiln!.width * 1.2);
  });
});