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
import {
  HARBOR_MILL_RECIPE,
  HARBOR_WORKSHOP_RECIPE,
} from "../buildings/procedural/proceduralRecipe";
import { createVillageMaterialKit } from "../kit";
import { createSketchBox, createSketchPlank, createSketchRoof } from "../sketchGeometry";
import type { ResolvedBuilding } from "../resolve";

function meshCount(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) count += 1;
  });
  return count;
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
  const deps: ProceduralCivicDeps = {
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
        _radiusTop,
        _radiusBottom,
        height,
        _radialSegments,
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
      makeCone: (
        parent,
        _radius,
        height,
        _radialSegments,
        mat,
        x,
        y,
        z
      ) => {
        const mesh = new THREE.Mesh(
          createSketchBox(0.2, height, 0.2, { seed: 3 }),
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
    addMesh: (parent, geometry, mat) => {
      const mesh = new THREE.Mesh(geometry, mat);
      parent.add(mesh);
      return mesh;
    },
    addCrate: (parent) => {
      const crate = new THREE.Group();
      parent.add(crate);
      return crate;
    },
    nextSketchSeed: () => 7,
    wobbleGeometry: (geo) => geo,
    geometryOwner: new WeakMap(),
    unitSphere: new THREE.SphereGeometry(0.1, 6, 6),
    bushSphere: new THREE.SphereGeometry(0.1, 6, 6),
  };
  return deps;
}

const civicBuilding = (kind: ResolvedBuilding["kind"]): ResolvedBuilding => ({
  id: `${kind}-2-2`,
  kind,
  x: 2,
  z: 2,
  height: 1,
  facing: 0,
  paletteIndex: 1,
  baseElevation: 0,
});

describe("proceduralCivicCompose", () => {
  it("builds workshop open bay from recipe dispatch", () => {
    const result = buildCivicFromRecipe(
      HARBOR_WORKSHOP_RECIPE,
      stubCivicDeps(),
      civicBuilding("workshop"),
      composeBuilding(BUILDING_DEFINITIONS.workshop, { state: "complete" })
    );
      expect(result.group.getObjectByName("workshop-open-bay")).not.toBeNull();
      expect(result.group.getObjectByName("workshop-lumber-rack")).not.toBeNull();
      expect(meshCount(result.group)).toBeGreaterThan(8);
  });

  it("spins mill wheel when attachment is active", () => {
    const building = civicBuilding("mill");
    const composition = composeBuilding(BUILDING_DEFINITIONS.mill, {
      state: "complete",
    });
    const charm = resolveBuildingCharm(
      building.id,
      building.kind,
      building.paletteIndex
    );
    const result = composeMill(
      stubCivicDeps(),
      building,
      composition,
      charm
    );
    expect(result.group.getObjectByName("mill-tower")).not.toBeNull();
    if (composition.attachmentIds.includes("mill-wheel-spin")) {
      expect(result.spin?.name).toBe("mill-waterwheel");
      expect(result.spinSpeed).toBeGreaterThan(0);
    }
  });

  it("builds identity dressing for complete workshop", () => {
    const building = civicBuilding("workshop");
    const charm = resolveBuildingCharm(
      building.id,
      building.kind,
      building.paletteIndex
    );
    const deps = stubCivicDeps();
    try {
      const result = composeWorkshop(
        deps,
        building,
        composeBuilding(BUILDING_DEFINITIONS.workshop, { state: "complete" }),
        charm
      );
      expect(result.group.getObjectByName("recipe-sockets")).not.toBeNull();
      expect(meshCount(result.group)).toBeGreaterThan(40);
      expect(result.sway?.length).toBeGreaterThan(0);
    } finally {
      deps.kit.dispose();
    }
  });
});