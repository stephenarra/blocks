/**
 * Civic trade building composition (workshop, boathouse, mill, smokehouse, kiln).
 */

import * as THREE from "three";

import type { BuildingComposition } from "../../buildingRegistry";
import { compositionHasAttachment } from "../../buildingRegistry";
import type { ResolvedBuilding } from "../../resolve";
import type { GableRoofCraftOptions } from "../../gableRoofAssembly";
import type { HarborCottageLayout, SketchPartOptions } from "./proceduralCompose";
import {
  defaultCharmBounds,
  resolveBuildingCharm,
  type BuildingCharm,
} from "./proceduralCharm";
import { appendProceduralCharmDressing } from "./proceduralCharmDressing";
import { createSwayPiece, type ProceduralSwayPiece } from "./proceduralSway";
import type { BuildingRecipe } from "./proceduralRecipe";
import {
  HARBOR_BOATHOUSE_RECIPE,
  HARBOR_KILN_RECIPE,
  HARBOR_MILL_RECIPE,
  HARBOR_SMOKEHOUSE_RECIPE,
  HARBOR_WORKSHOP_RECIPE,
} from "./proceduralRecipe";
import type { VillageMaterialKit } from "../../kit";
import {
  appendTradeShedRoof,
} from "./proceduralRoofCraft";
import { dispatchCivicRecipeSockets } from "./proceduralSocketDispatch";
import type { WobbleOptions } from "../../sketchGeometry";

export interface ProceduralCivicTools {
  makeBox: (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options?: SketchPartOptions
  ) => THREE.Mesh;
  makePlank: (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options?: SketchPartOptions
  ) => THREE.Mesh;
  makeGableRoof: (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    craft?: GableRoofCraftOptions
  ) => THREE.Group;
  makeCylinder: (
    parent: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options?: SketchPartOptions
  ) => THREE.Mesh;
  makeCone: (
    parent: THREE.Object3D,
    radius: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options?: SketchPartOptions
  ) => THREE.Mesh;
}

export interface ProceduralVillageMaterials {
  stone: THREE.Material;
  cream: THREE.Material;
  warmStone: THREE.Material;
  wood: THREE.Material;
  woodDark: THREE.Material;
  woodLight: THREE.Material;
  stoneDark: THREE.Material;
  window: THREE.Material;
  slate: THREE.Material;
  roofTerracotta: THREE.Material;
  thatch: THREE.Material;
  terracotta: THREE.Material;
  ochre: THREE.Material;
  bread: THREE.Material;
  smoke: THREE.Material;
}

export interface ProceduralMeshAddOptions {
  position?: readonly [number, number, number];
  scale?: number | readonly [number, number, number];
  rotation?: readonly [number, number, number];
  outline?: boolean;
  edgeThreshold?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export interface ProceduralCivicDeps {
  kit: VillageMaterialKit;
  tools: ProceduralCivicTools;
  mats: ProceduralVillageMaterials;
  roofFor: (paletteIndex: number) => THREE.Material;
  addMesh: (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options?: ProceduralMeshAddOptions
  ) => THREE.Mesh;
  addCrate: (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale?: number,
    seed?: number
  ) => THREE.Object3D;
  nextSketchSeed: () => number;
  wobbleGeometry: (
    geometry: THREE.BufferGeometry,
    options?: WobbleOptions
  ) => THREE.BufferGeometry;
  geometryOwner: WeakMap<THREE.BufferGeometry, string>;
  unitSphere: THREE.BufferGeometry;
  bushSphere: THREE.BufferGeometry;
}

export interface ProceduralSmokePuff {
  mesh: THREE.Mesh;
  phase: number;
}

export interface ProceduralBuildResult {
  group: THREE.Group;
  spin: THREE.Object3D | null;
  spinSpeed: number;
  smoke?: ProceduralSmokePuff[];
  smokeOrigin?: readonly [number, number, number];
  sway?: ProceduralSwayPiece[];
}

function mountCivicArchitecture(
  deps: ProceduralCivicDeps,
  group: THREE.Group,
  recipe: BuildingRecipe,
  layout: HarborCottageLayout,
  charm: BuildingCharm,
  options: {
    hasLeadedWindows: boolean;
    showRoof: boolean;
  }
): void {
  dispatchCivicRecipeSockets(group, deps.kit, recipe, layout, {
    seed: charm.seed,
    hasLeadedWindows: options.hasLeadedWindows,
    showRoof: options.showRoof,
    showUpperTimber: options.showRoof,
  });
}

export function composeWorkshop(
  deps: ProceduralCivicDeps,
  building: ResolvedBuilding,
  composition: BuildingComposition,
  charm: BuildingCharm
): ProceduralBuildResult {
  const { tools, mats, roofFor } = deps;
  const { makeBox, makePlank } = tools;
  const workshopGroup = new THREE.Group();
  workshopGroup.name = "workshop-open-bay";
  workshopGroup.rotation.y = charm.yawSkew;
  workshopGroup.position.y = charm.plinthSink;
  const sway: ProceduralSwayPiece[] = [];
  const roof = roofFor(building.paletteIndex);
  const showRoof = composition.tiers.roof;
  const hasIdentity = compositionHasAttachment(composition, "workshop-identity");
  const wall =
    building.paletteIndex % 4 === 1 ? mats.warmStone : mats.cream;
  const timberAccent =
    building.paletteIndex % 3 === 0 ? mats.woodLight : mats.wood;

  makeBox(workshopGroup, 0.92, 0.1, 0.82, mats.stone, 0, 0.05, -0.02, {
    outline: true,
    batter: 0.08,
    belly: 0.025,
  });
  makeBox(workshopGroup, 0.74, 0.66, 0.08, wall, 0, 0.43, -0.34, {
    outline: true,
    batter: 0.055,
    belly: 0.025,
  });
  for (const sx of [-1, 1]) {
    makeBox(
      workshopGroup,
      0.09,
      0.82,
      0.09,
      mats.woodDark,
      sx * 0.38,
      0.46,
      0.32,
      { outline: true, batter: 0.04, belly: 0.02 }
    );
    makeBox(
      workshopGroup,
      0.08,
      0.58,
      0.42,
      wall,
      sx * 0.36,
      0.39,
      -0.06,
      { outline: true, batter: 0.05, belly: 0.02 }
    );
  }
  makeBox(workshopGroup, 0.62, 0.54, 0.04, mats.woodDark, 0, 0.38, 0.3, {
    outline: false,
    receiveShadow: true,
    castShadow: false,
  });
  const workshopPostTop = 0.87;
  for (const sx of [-1, 1]) {
    makePlank(
      workshopGroup,
      0.52,
      0.06,
      0.08,
      mats.woodDark,
      sx * 0.08,
      workshopPostTop - 0.03,
      0.02,
      { outline: true, seed: charm.seed + 410 + sx }
    );
  }
  makePlank(
    workshopGroup,
    1.02,
    0.07,
    0.1,
    mats.woodDark,
    0,
    workshopPostTop,
    -0.12,
    { outline: true, seed: charm.seed + 415 }
  );
  if (showRoof) {
    appendTradeShedRoof(
      workshopGroup,
      tools,
      roof,
      1.02,
      0.9,
      workshopPostTop + 0.02,
      workshopPostTop - 0.16,
      -0.38,
      0.34,
      charm.seed + 401
    );
  }

  const workshopBounds: HarborCottageLayout = {
    bodyWidth: 0.74,
    bodyDepth: 0.76,
    frontZ: 0.36,
    eaveY: 0.96,
    roofWidth: 1.02,
    roofHeight: 0.24,
    roofDepth: 0.9,
    chimneyX: 0,
  };
  mountCivicArchitecture(
    deps,
    workshopGroup,
    HARBOR_WORKSHOP_RECIPE,
    workshopBounds,
    charm,
    { hasLeadedWindows: hasIdentity, showRoof }
  );

  const lumberRack = new THREE.Group();
  lumberRack.name = "workshop-lumber-rack";
  lumberRack.position.set(0.41, 0, -0.06);
  workshopGroup.add(lumberRack);
  for (let row = 0; row < 5; row += 1) {
    makePlank(
      lumberRack,
      row % 2 === 0 ? 0.58 : 0.5,
      0.06,
      0.1,
      row % 2 === 0 ? timberAccent : mats.wood,
      -0.04 + row * 0.028,
      0.22 + row * 0.1,
      (row % 2 === 0 ? 0.02 : -0.02),
      {
        outline: true,
        rotation: [0, Math.PI / 2, row * 0.04 - 0.05],
        seed: charm.seed + row * 19,
      }
    );
  }
  for (const sx of [-1, 1]) {
    makeBox(
      lumberRack,
      0.07,
      0.92,
      0.07,
      mats.woodDark,
      sx * 0.27,
      0.46,
      0,
      { outline: true, batter: 0.03, seed: charm.seed + sx * 7 }
    );
  }

  makeBox(workshopGroup, 0.54, 0.12, 0.22, mats.woodLight, -0.08, 0.24, 0.16, {
    outline: true,
    batter: 0.04,
    belly: 0.018,
  });
  makeBox(workshopGroup, 0.58, 0.045, 0.26, mats.wood, -0.08, 0.3225, 0.16, {
    outline: true,
    batter: 0.03,
    belly: 0.012,
  });
  for (const sx of [-1, 1]) {
    makeBox(
      workshopGroup,
      0.05,
      0.2,
      0.05,
      mats.woodDark,
      -0.08 + sx * 0.22,
      0.15,
      0.16,
      { outline: true }
    );
  }
  if (hasIdentity) {
    makeBox(workshopGroup, 0.38, 0.28, 0.035, mats.woodLight, 0.02, 0.52, -0.255, {
      outline: true,
      batter: 0.04,
      belly: 0.015,
    });
    makePlank(workshopGroup, 0.22, 0.05, 0.02, mats.stoneDark, -0.06, 0.56, -0.228, {
      outline: true,
      rotation: [0, 0, 0.35],
    });
    makeBox(workshopGroup, 0.045, 0.18, 0.025, mats.woodDark, 0.11, 0.52, -0.226, {
      outline: true,
    });
    makeBox(workshopGroup, 0.11, 0.065, 0.04, mats.wood, 0.11, 0.62, -0.226, {
      outline: true,
    });
    makeBox(workshopGroup, 0.06, 0.8, 0.06, mats.woodDark, 0.41, 0.45, 0.2, {
      outline: true,
    });
    makeBox(workshopGroup, 0.06, 0.8, 0.06, mats.woodDark, 0.41, 0.45, -0.2, {
      outline: true,
    });
    for (let row = 0; row < 4; row += 1) {
      makePlank(
        workshopGroup,
        row % 2 === 0 ? 0.5 : 0.44,
        0.055,
        0.085,
        row % 2 === 0 ? mats.woodLight : mats.wood,
        0.39 + row * 0.012,
        0.26 + row * 0.09,
        -0.02 + (row % 2 === 0 ? 0.015 : -0.015),
        {
          outline: true,
          rotation: [0, Math.PI / 2, row * 0.025 - 0.03],
        }
      );
    }
    makeBox(workshopGroup, 0.24, 0.06, 0.08, mats.woodLight, 0.22, 0.18, 0.36, {
      outline: true,
    });
    for (const sx of [-1, 1]) {
      makePlank(
        workshopGroup,
        0.06,
        0.2,
        0.05,
        mats.wood,
        0.22 + sx * 0.09,
        0.1,
        0.36,
        { outline: true, rotation: [0, 0, sx * 0.28] }
      );
    }
    const toolHang = createSwayPiece(
      workshopGroup,
      "workshop-tool-sway",
      [0.11, 0.56, -0.22],
      charm.seed * 0.002,
      0.95 + charm.detailDensity * 0.35,
      0.14
    );
    makeBox(
      toolHang.object,
      0.045,
      0.18,
      0.025,
      mats.woodDark,
      0,
      -0.08,
      0,
      { outline: true, seed: charm.seed + 31 }
    );
    makeBox(
      toolHang.object,
      0.11,
      0.065,
      0.04,
      mats.wood,
      0.02,
      0.02,
      0,
      { outline: true, seed: charm.seed + 32 }
    );
    sway.push(toolHang);
  }

  return { group: workshopGroup, spin: null, spinSpeed: 0, sway };
}

export function composeBoathouse(
  deps: ProceduralCivicDeps,
  building: ResolvedBuilding,
  composition: BuildingComposition,
  charm: BuildingCharm
): ProceduralBuildResult {
  const { tools, mats, addMesh, addCrate } = deps;
  const { makeBox, makePlank, makeCylinder } = tools;
  const boathouseGroup = new THREE.Group();
  boathouseGroup.name = "boathouse-slip";
  boathouseGroup.rotation.y = charm.yawSkew;
  boathouseGroup.position.y = charm.plinthSink;
  const sway: ProceduralSwayPiece[] = [];
  const roof =
    building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta;
  const showRoof = composition.tiers.roof;
  const hasIdentity = compositionHasAttachment(
    composition,
    "boathouse-identity"
  );
  const wall =
    building.paletteIndex % 4 === 3 ? mats.warmStone : mats.cream;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      makeCylinder(
        boathouseGroup,
        0.05,
        0.065,
        0.78,
        6,
        mats.stone,
        sx * 0.42,
        -0.14,
        sz * 0.34,
        { outline: true, edgeThreshold: 42 }
      );
    }
  }
  makeBox(boathouseGroup, 1.02, 0.1, 0.88, mats.woodDark, 0, 0.07, -0.02, {
    outline: true,
    batter: 0.04,
    belly: 0.02,
  });
  for (let i = 0; i < 5; i += 1) {
    makePlank(
      boathouseGroup,
      0.74,
      0.045,
      0.105,
      i % 2 === 0 ? mats.woodLight : mats.wood,
      0,
      0.135,
      -0.27 + i * 0.135,
      { outline: true, rotation: [0, 0, (i - 2) * 0.008] }
    );
  }
  for (const sx of [-1, 1]) {
    makeBox(
      boathouseGroup,
      0.08,
      0.58,
      0.66,
      wall,
      sx * 0.44,
      0.45,
      -0.06,
      { outline: true, batter: 0.055, belly: 0.02 }
    );
  }
  makeBox(boathouseGroup, 0.9, 0.58, 0.08, wall, 0, 0.45, -0.4, {
    outline: true,
    batter: 0.055,
    belly: 0.025,
  });
  const boathouseWallTop = 0.74;
  if (showRoof) {
    makePlank(
      boathouseGroup,
      1.04,
      0.07,
      0.1,
      mats.woodDark,
      0,
      boathouseWallTop,
      -0.14,
      { outline: true, seed: charm.seed + 500 }
    );
    appendTradeShedRoof(
      boathouseGroup,
      tools,
      roof,
      1.08,
      0.94,
      boathouseWallTop + 0.02,
      boathouseWallTop - 0.14,
      -0.4,
      0.4,
      charm.seed + 501
    );
    const ridgeBeam = new THREE.Group();
    ridgeBeam.name = "boathouse-ridge-beam";
    boathouseGroup.add(ridgeBeam);
    makePlank(ridgeBeam, 1.12, 0.07, 0.09, mats.woodDark, 0, boathouseWallTop + 0.06, 0.38, {
      outline: true,
      rotation: [0.08, 0, 0],
      seed: charm.seed + 502,
    });
  }
  mountCivicArchitecture(
    deps,
    boathouseGroup,
    HARBOR_BOATHOUSE_RECIPE,
    {
      bodyWidth: 0.9,
      bodyDepth: 0.76,
      frontZ: 0.38,
      eaveY: 0.82,
      roofWidth: 1.08,
      roofHeight: 0.22,
      roofDepth: 0.94,
      chimneyX: 0,
    },
    charm,
    { hasLeadedWindows: hasIdentity, showRoof }
  );

  if (hasIdentity) {
    makeBox(boathouseGroup, 0.34, 0.075, 0.54, mats.woodLight, -0.04, 0.205, 0.14, {
      outline: true,
      batter: 0.14,
      belly: 0.05,
    });
    for (const sx of [-1, 1]) {
      makeBox(
        boathouseGroup,
        0.045,
        0.095,
        0.48,
        mats.wood,
        -0.04 + sx * 0.155,
        0.255,
        0.14,
        { outline: true }
      );
    }
    makeBox(boathouseGroup, 0.3, 0.045, 0.055, mats.woodDark, -0.04, 0.26, 0.39, {
      outline: true,
    });
    for (let i = 0; i < 2; i += 1) {
      makePlank(
        boathouseGroup,
        0.045,
        0.74,
        0.026,
        mats.woodLight,
        -0.42 + i * 0.045,
        0.43,
        0.34 + i * 0.025,
        {
          outline: true,
          rotation: [0.18 + i * 0.04, 0, -0.2 - i * 0.04],
        }
      );
      makeBox(
        boathouseGroup,
        0.09,
        0.16,
        0.028,
        mats.wood,
        -0.48 + i * 0.045,
        0.8,
        0.29 + i * 0.025,
        { outline: true, rotation: [0.18 + i * 0.04, 0, -0.2 - i * 0.04] }
      );
    }
    for (const sz of [-1, 1]) {
      makeCylinder(
        boathouseGroup,
        0.025,
        0.032,
        0.68,
        6,
        mats.woodDark,
        0.43,
        0.4,
        sz * 0.18,
        { outline: true, edgeThreshold: 42, rotation: [sz * 0.04, 0, 0.04] }
      );
    }
    makePlank(
      boathouseGroup,
      0.5,
      0.038,
      0.04,
      mats.wood,
      0.43,
      0.7,
      0,
      { outline: true, rotation: [0, Math.PI / 2, 0.02] }
    );
    makeBox(boathouseGroup, 0.035, 0.28, 0.33, mats.ochre, 0.43, 0.54, 0, {
      outline: false,
      batter: 0.13,
      belly: 0.05,
      rotation: [0, 0, 0.02],
    });
    makeCylinder(
      boathouseGroup,
      0.07,
      0.075,
      0.035,
      8,
      mats.woodLight,
      0.22,
      0.17,
      0.34,
      { outline: false }
    );
    addCrate(boathouseGroup, -0.28, 0.155, -0.25, 0.78, 8620);
    const buoy = createSwayPiece(
      boathouseGroup,
      "boathouse-buoy-sway",
      [0.22, 0.2, 0.34],
      charm.seed * 0.003,
      1.2,
      0.09
    );
    makeCylinder(
      buoy.object,
      0.05,
      0.055,
      0.08,
      8,
      mats.woodLight,
      0,
      0,
      0,
      { outline: false }
    );
    sway.push(buoy);
  }

  return { group: boathouseGroup, spin: null, spinSpeed: 0, sway };
}

export function composeMill(
  deps: ProceduralCivicDeps,
  building: ResolvedBuilding,
  composition: BuildingComposition,
  charm: BuildingCharm
): ProceduralBuildResult {
  const { tools, mats, addMesh, nextSketchSeed, wobbleGeometry, geometryOwner, unitSphere } =
    deps;
  const { makeBox, makePlank, makeCylinder, makeCone } = tools;
  const millGroup = new THREE.Group();
  millGroup.rotation.y = charm.yawSkew;
  millGroup.position.y = charm.plinthSink;
  const roof =
    building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta;
  const showRoof = composition.tiers.roof;
  const wall =
    building.paletteIndex % 4 === 1 ? mats.warmStone : mats.cream;
  const hasWheel = compositionHasAttachment(composition, "mill-wheel-spin");

  makeCylinder(millGroup, 0.34, 0.38, 0.14, 10, mats.stone, 0, 0.07, 0, {
    outline: true,
    edgeThreshold: 40,
  });

  const tower = new THREE.Group();
  tower.name = "mill-tower";
  millGroup.add(tower);
  makeCylinder(tower, 0.22, 0.28, 1.14, 8, wall, 0, 0.71, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(tower, 0.265, 0.275, 0.05, 8, mats.woodDark, 0, 0.33, 0, {
    outline: true,
    edgeThreshold: 42,
  });
  makeCylinder(tower, 0.238, 0.244, 0.045, 8, mats.woodDark, 0, 1.075, 0, {
    outline: true,
    edgeThreshold: 42,
  });
  if (showRoof) {
    makeCone(millGroup, 0.26, 0.4, 8, roof, 0, 1.48, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    addMesh(millGroup, unitSphere, mats.ochre, {
      position: [0, 1.7, 0],
      scale: 0.045,
      outline: false,
    });
  }

  let wheel: THREE.Object3D | undefined;
  if (hasWheel) {
    const wheelGroup = new THREE.Group();
    wheelGroup.name = "mill-waterwheel";
    wheelGroup.userData.dynamic = true;
    wheelGroup.position.set(-0.34, 0.52, 0.36);
    millGroup.add(wheelGroup);
    const rimGeo = wobbleGeometry(new THREE.TorusGeometry(0.31, 0.04, 6, 14), {
      amplitude: 0.008,
      frequency: 4,
      seed: nextSketchSeed(),
    });
    geometryOwner.set(rimGeo, "owned");
    addMesh(wheelGroup, rimGeo, mats.woodDark, {
      outline: true,
      edgeThreshold: 38,
    });
    const innerRimGeo = wobbleGeometry(
      new THREE.TorusGeometry(0.21, 0.026, 5, 12),
      {
        amplitude: 0.006,
        frequency: 4,
        seed: nextSketchSeed(),
      }
    );
    geometryOwner.set(innerRimGeo, "owned");
    addMesh(wheelGroup, innerRimGeo, mats.wood, {
      outline: false,
    });
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      makePlank(
        wheelGroup,
        0.56,
        0.04,
        0.05,
        i % 2 === 0 ? mats.wood : mats.woodLight,
        0,
        0,
        0,
        { outline: true, rotation: [0, 0, angle] }
      );
    }
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      makeBox(
        wheelGroup,
        0.1,
        0.065,
        0.055,
        mats.woodLight,
        Math.cos(angle) * 0.32,
        Math.sin(angle) * 0.32,
        0,
        { outline: true, rotation: [0, 0, angle] }
      );
    }
    makeCylinder(
      wheelGroup,
      0.045,
      0.045,
      0.12,
      8,
      mats.woodDark,
      0,
      0,
      0,
      { outline: true, edgeThreshold: 42, rotation: [Math.PI / 2, 0, 0] }
    );
    wheel = wheelGroup;
  }

  mountCivicArchitecture(
    deps,
    millGroup,
    HARBOR_MILL_RECIPE,
    {
      bodyWidth: 0.46,
      bodyDepth: 0.46,
      frontZ: 0.28,
      eaveY: 1.14,
      roofWidth: 0.5,
      roofHeight: 0.38,
      roofDepth: 0.5,
      chimneyX: 0,
    },
    charm,
    { hasLeadedWindows: true, showRoof }
  );

  return {
    group: millGroup,
    spin: wheel ?? null,
    spinSpeed: wheel ? 0.72 + (building.paletteIndex % 3) * 0.11 : 0,
  };
}

export function composeSmokehouse(
  deps: ProceduralCivicDeps,
  building: ResolvedBuilding,
  composition: BuildingComposition,
  charm: BuildingCharm
): ProceduralBuildResult {
  const { tools, mats, addMesh, bushSphere, unitSphere } = deps;
  const { makeBox, makePlank, makeGableRoof, makeCylinder } = tools;
  const smokehouseGroup = new THREE.Group();
  smokehouseGroup.rotation.y = charm.yawSkew;
  smokehouseGroup.position.y = charm.plinthSink;
  const sway: ProceduralSwayPiece[] = [];
  const roof =
    building.paletteIndex % 2 === 0 ? mats.thatch : mats.roofTerracotta;
  const showRoof = composition.tiers.roof;
  const hasIdentity = compositionHasAttachment(
    composition,
    "smokehouse-identity"
  );
  const hasSmoke = compositionHasAttachment(
    composition,
    "smokehouse-vent-smoke"
  );
  const wall =
    building.paletteIndex % 3 === 1 ? mats.woodLight : mats.cream;

  makeBox(smokehouseGroup, 0.98, 0.1, 0.84, mats.stone, 0, 0.05, 0.02, {
    outline: true,
    batter: 0.08,
    belly: 0.025,
  });
  makeBox(smokehouseGroup, 0.92, 0.3, 0.72, wall, 0, 0.25, 0.04, {
    outline: true,
    batter: 0.06,
    belly: 0.025,
  });
  if (showRoof) {
    makeGableRoof(smokehouseGroup, 1.02, 0.18, 0.84, roof, 0, 0.4, 0.04);
  }
  mountCivicArchitecture(
    deps,
    smokehouseGroup,
    HARBOR_SMOKEHOUSE_RECIPE,
    {
      bodyWidth: 0.92,
      bodyDepth: 0.72,
      frontZ: 0.36,
      eaveY: 0.4,
      roofWidth: 1.02,
      roofHeight: 0.18,
      roofDepth: 0.84,
      chimneyX: 0.28,
    },
    charm,
    { hasLeadedWindows: hasIdentity, showRoof }
  );

  const vent = new THREE.Group();
  vent.name = "smokehouse-vent";
  vent.position.set(0.28, 0.42, -0.12);
  vent.rotation.set(-0.03, 0, 0.06);
  smokehouseGroup.add(vent);
  const ventStack = new THREE.Group();
  ventStack.name = "smokehouse-vent-stack";
  vent.add(ventStack);
  makeBox(ventStack, 0.16, 0.72, 0.16, mats.woodDark, 0, 0.36, 0, {
    outline: true,
    batter: 0.07,
    belly: 0.03,
  });
  if (showRoof) {
    makeBox(ventStack, 0.22, 0.05, 0.22, mats.stoneDark, 0, 0.74, 0, {
      outline: true,
      batter: -0.1,
      belly: 0.015,
    });
  }

  if (hasIdentity && showRoof) {
    makeCylinder(
      smokehouseGroup,
      0.01,
      0.012,
      0.5,
      4,
      mats.woodDark,
      -0.18,
      0.47,
      0.31,
      {
        outline: false,
        castShadow: false,
        rotation: [0, 0, Math.PI / 2],
      }
    );
      for (let i = 0; i < 3; i += 1) {
        const hang = createSwayPiece(
          smokehouseGroup,
          "smokehouse-cure-sway",
          [-0.34 + i * 0.16, 0.4, 0.31],
          i * 0.7 + charm.seed * 0.001,
          0.85 + i * 0.08,
          0.11
        );
        addMesh(hang.object, unitSphere, mats.bread, {
          position: [0, 0, 0],
          scale: [0.035, 0.055, 0.028],
          outline: false,
          castShadow: false,
        });
        sway.push(hang);
      }
    }

  const smokeOrigin = [0.28, 1.22, -0.12] as const;
  let smoke: ProceduralSmokePuff[] | undefined;
  if (hasSmoke) {
    const smokeRoot = new THREE.Group();
    smokeRoot.name = "smokehouse-smoke";
    smokeRoot.userData.dynamic = true;
    smokehouseGroup.add(smokeRoot);
    smoke = [];
    for (let i = 0; i < 4; i += 1) {
      const puff = addMesh(smokeRoot, bushSphere, mats.smoke, {
        position: [smokeOrigin[0], smokeOrigin[1], smokeOrigin[2]],
        scale: 0.001,
        outline: false,
        castShadow: false,
        receiveShadow: false,
      });
      puff.userData.dynamic = true;
      smoke.push({
        mesh: puff,
        phase: i / 4 + (building.paletteIndex % 5) * 0.07,
      });
    }
  }

  return {
    group: smokehouseGroup,
    spin: null,
    spinSpeed: 0,
    smoke,
    smokeOrigin: hasSmoke ? smokeOrigin : undefined,
    sway,
  };
}

export function composeKiln(
  deps: ProceduralCivicDeps,
  building: ResolvedBuilding,
  composition: BuildingComposition,
  charm: BuildingCharm
): ProceduralBuildResult {
  const { tools, mats, addMesh, unitSphere } = deps;
  const { makeBox, makePlank, makeCylinder } = tools;
  const kilnGroup = new THREE.Group();
  kilnGroup.rotation.y = charm.yawSkew;
  kilnGroup.position.y = charm.plinthSink;
  const showRoof = composition.tiers.roof;
  const bodyMaterial =
    building.paletteIndex % 3 === 0 ? mats.warmStone : mats.terracotta;

  makeCylinder(kilnGroup, 0.42, 0.46, 0.12, 12, mats.stone, 0, 0.06, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(kilnGroup, 0.34, 0.39, 0.48, 12, bodyMaterial, 0, 0.36, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(kilnGroup, 0.24, 0.33, 0.26, 12, bodyMaterial, 0, 0.74, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(kilnGroup, 0.36, 0.365, 0.035, 12, mats.stoneDark, 0, 0.22, 0, {
    outline: false,
    edgeThreshold: 40,
  });
  makeCylinder(kilnGroup, 0.315, 0.32, 0.035, 12, mats.stoneDark, 0, 0.53, 0, {
    outline: false,
    edgeThreshold: 40,
  });
  if (showRoof) {
    const kilnStack = new THREE.Group();
    kilnStack.name = "kiln-stack";
    kilnGroup.add(kilnStack);
    makeCylinder(
      kilnStack,
      0.08,
      0.11,
      0.48,
      8,
      mats.stoneDark,
      0.22,
      1.02,
      -0.16,
      { outline: true, edgeThreshold: 42 }
    );
    makeBox(kilnStack, 0.24, 0.045, 0.24, mats.stone, 0.22, 1.28, -0.16, {
      outline: true,
      batter: -0.12,
      belly: 0.012,
    });
    addMesh(kilnStack, unitSphere, mats.ochre, {
      position: [0.22, 1.34, -0.16],
      scale: 0.03,
      outline: false,
    });
  }

  const mouth = new THREE.Group();
  mouth.name = "kiln-mouth";
  mouth.position.set(0, 0.3, 0.33);
  kilnGroup.add(mouth);
  makeBox(mouth, 0.24, 0.24, 0.05, mats.stoneDark, 0, 0, 0, {
    outline: true,
    batter: 0.08,
    belly: 0.025,
  });
  makeBox(mouth, 0.27, 0.045, 0.08, mats.stone, 0, 0.145, 0.015, {
    outline: true,
    batter: 0.04,
    belly: 0.012,
  });
  makePlank(kilnGroup, 0.2, 0.06, 0.08, mats.wood, -0.39, 0.16, 0.16, {
    outline: true,
    rotation: [0, Math.PI / 2, 0.025],
  });
  makePlank(kilnGroup, 0.18, 0.055, 0.075, mats.woodLight, -0.39, 0.225, 0.15, {
    outline: true,
    rotation: [0, Math.PI / 2, -0.035],
  });

  mountCivicArchitecture(
    deps,
    kilnGroup,
    HARBOR_KILN_RECIPE,
    {
      bodyWidth: 0.42,
      bodyDepth: 0.42,
      frontZ: 0.33,
      eaveY: 0.8,
      roofWidth: 0.44,
      roofHeight: 0.32,
      roofDepth: 0.44,
      chimneyX: 0.14,
    },
    charm,
    { hasLeadedWindows: false, showRoof }
  );

  return { group: kilnGroup, spin: null, spinSpeed: 0 };
}

export function buildCivicFromRecipe(
  recipe: BuildingRecipe,
  deps: ProceduralCivicDeps,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const charm = resolveBuildingCharm(
    building.id,
    building.kind,
    building.paletteIndex
  );
  let result: ProceduralBuildResult;
  switch (recipe.id) {
    case HARBOR_WORKSHOP_RECIPE.id:
      result = composeWorkshop(deps, building, composition, charm);
      break;
    case HARBOR_BOATHOUSE_RECIPE.id:
      result = composeBoathouse(deps, building, composition, charm);
      break;
    case HARBOR_MILL_RECIPE.id:
      result = composeMill(deps, building, composition, charm);
      break;
    case HARBOR_SMOKEHOUSE_RECIPE.id:
      result = composeSmokehouse(deps, building, composition, charm);
      break;
    case HARBOR_KILN_RECIPE.id:
      result = composeKiln(deps, building, composition, charm);
      break;
    default:
      throw new Error(`proceduralCivicCompose: unknown civic recipe "${recipe.id}"`);
  }
  appendProceduralCharmDressing(
    result.group,
    deps.tools,
    deps.mats,
    charm,
    defaultCharmBounds(building.kind)
  );
  return result;
}