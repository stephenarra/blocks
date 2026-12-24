/**
 * Hero Studio previews for live skyline buildings (inn uses `halfTimberHouse.ts`).
 */

import * as THREE from "three";

import {
  compositionHasAttachment,
  type BuildingComposition,
} from "../buildingRegistry";
import type { ProceduralBuildResult } from "../buildings/procedural/proceduralCivicCompose";
import {
  defaultCharmBounds,
  resolveBuildingCharm,
} from "../buildings/procedural/proceduralCharm";
import { appendProceduralCharmDressing } from "../buildings/procedural/proceduralCharmDressing";
import type { ResolvedBuilding } from "../resolve";
import type { StudioCraftContext } from "./studioCraftContext";

export function buildStudioChapel(
  ctx: StudioCraftContext,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { makeBox, makeGableRoof, makeCone } = ctx.deps.tools;
  const { mats, addMesh, unitSphere } = ctx.deps;
  const chapelGroup = new THREE.Group();
  const wall =
    building.paletteIndex % 3 === 1 ? mats.warmStone : mats.cream;
  const showRoof = composition.tiers.roof;

  makeBox(chapelGroup, 0.74, 0.1, 0.86, mats.stone, 0, 0.05, 0, {
    outline: true,
    batter: 0.08,
    belly: 0.025,
  });
  makeBox(chapelGroup, 0.66, 0.88, 0.78, wall, 0, 0.54, 0, {
    outline: true,
    batter: 0.055,
    belly: 0.025,
  });
  if (showRoof) {
    makeGableRoof(chapelGroup, 0.9, 0.72, 0.92, mats.slate, 0, 0.98, 0);
    const steeple = new THREE.Group();
    steeple.name = "chapel-steeple";
    steeple.userData.dynamic = true;
    chapelGroup.add(steeple);
    makeBox(steeple, 0.24, 1.72, 0.2, mats.stone, 0, 0.94, 0.39, {
      outline: true,
    });
    makeBox(steeple, 0.13, 0.18, 0.03, mats.woodDark, 0, 1.5, 0.495, {
      outline: true,
    });
    addMesh(steeple, unitSphere, mats.ochre, {
      position: [0, 1.49, 0.512],
      scale: [0.05, 0.058, 0.035],
      outline: false,
    });
    makeCone(steeple, 0.155, 0.74, 8, mats.slate, 0, 2.17, 0.39, {
      outline: true,
      edgeThreshold: 40,
    });
    addMesh(steeple, unitSphere, mats.ochre, {
      position: [0, 2.56, 0.39],
      scale: 0.027,
      outline: false,
    });
  }

  const charm = resolveBuildingCharm(building.id, building.kind, building.paletteIndex);
  appendProceduralCharmDressing(
    chapelGroup,
    ctx.deps.tools,
    mats,
    charm,
    defaultCharmBounds("chapel")
  );
  return { group: chapelGroup, spin: null, spinSpeed: 0 };
}

export function buildStudioWindmill(
  ctx: StudioCraftContext,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { makeBox, makeCylinder, makeCone, makePlank } = ctx.deps.tools;
  const { mats } = ctx.deps;
  const millGroup = new THREE.Group();
  const roof =
    building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta;
  const showRoof = composition.tiers.roof;
  const wall =
    building.paletteIndex % 4 === 1 ? mats.warmStone : mats.cream;

  makeCylinder(millGroup, 0.3, 0.34, 0.16, 10, mats.stone, 0, 0.08, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(millGroup, 0.145, 0.24, 1.52, 8, wall, 0, 0.92, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  if (showRoof) {
    makeCone(millGroup, 0.215, 0.4, 8, roof, 0, 1.88, 0, {
      outline: true,
      edgeThreshold: 40,
    });
  }

  let spin: THREE.Object3D | null = null;
  let spinSpeed = 0;
  if (showRoof) {
    makeCylinder(
      millGroup,
      0.055,
      0.065,
      0.1,
      8,
      mats.woodDark,
      0,
      1.56,
      0.203,
      { rotation: [Math.PI / 2, 0, 0], outline: true, edgeThreshold: 40 }
    );
    const sails = new THREE.Group();
    sails.position.set(0, 1.56, 0.253);
    sails.name = "windmill-sails";
    sails.userData.dynamic = true;
    millGroup.add(sails);
    for (let bladeIndex = 0; bladeIndex < 4; bladeIndex += 1) {
      const blade = new THREE.Group();
      blade.rotation.z = (bladeIndex * Math.PI) / 2;
      makePlank(blade, 0.42, 0.03, 0.035, mats.woodDark, 0, 0.21, 0, {
        outline: true,
        rotation: [0, 0, Math.PI / 2],
      });
      sails.add(blade);
    }
    spin = sails;
    spinSpeed = 0.62 + (building.paletteIndex % 3) * 0.12;
  }

  appendProceduralCharmDressing(
    millGroup,
    ctx.deps.tools,
    mats,
    resolveBuildingCharm(building.id, building.kind, building.paletteIndex),
    defaultCharmBounds("windmill")
  );
  return { group: millGroup, spin, spinSpeed };
}

export function buildStudioLighthouse(
  ctx: StudioCraftContext,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { makeBox, makeCylinder, makeCone } = ctx.deps.tools;
  const { mats, addMesh, unitSphere } = ctx.deps;
  const lighthouseGroup = new THREE.Group();
  const showRoof = composition.tiers.roof;

  makeCylinder(lighthouseGroup, 0.31, 0.35, 0.18, 12, mats.stone, 0, 0.09, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  const bands = [
    { rt: 0.245, rb: 0.275, mat: mats.cream },
    { rt: 0.225, rb: 0.245, mat: mats.terracotta },
    { rt: 0.205, rb: 0.225, mat: mats.cream },
    { rt: 0.185, rb: 0.205, mat: mats.terracotta },
    { rt: 0.165, rb: 0.185, mat: mats.cream },
  ];
  bands.forEach((band, index) => {
    makeCylinder(
      lighthouseGroup,
      band.rt,
      band.rb,
      0.44,
      12,
      band.mat,
      0,
      0.4 + index * 0.44,
      0,
      { outline: true, edgeThreshold: 40 }
    );
  });
  makeCylinder(lighthouseGroup, 0.23, 0.23, 0.07, 12, mats.stoneDark, 0, 2.405, 0, {
    outline: true,
    edgeThreshold: 40,
  });

  const lantern = new THREE.Group();
  lantern.name = "lighthouse-lantern";
  lantern.position.set(0, 2.57, 0);
  lantern.userData.dynamic = true;
  lighthouseGroup.add(lantern);
  makeCylinder(lantern, 0.135, 0.155, 0.26, 10, mats.window, 0, 0, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  addMesh(lantern, unitSphere, mats.window, {
    position: [0, 0, 0],
    scale: 0.085,
    outline: false,
    castShadow: false,
  });
  if (showRoof) {
    makeCone(lighthouseGroup, 0.24, 0.28, 10, mats.roofTerracotta, 0, 2.83, 0, {
      outline: true,
      edgeThreshold: 40,
    });
  }

  appendProceduralCharmDressing(
    lighthouseGroup,
    ctx.deps.tools,
    mats,
    resolveBuildingCharm(building.id, building.kind, building.paletteIndex),
    defaultCharmBounds("lighthouse")
  );
  return { group: lighthouseGroup, spin: null, spinSpeed: 0 };
}

export function buildStudioMarket(
  ctx: StudioCraftContext,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { makeBox } = ctx.deps.tools;
  const { mats, addMesh, unitSphere } = ctx.deps;
  const marketGroup = new THREE.Group();
  const stripeA = ctx.roofFor(building.paletteIndex);
  const stripeB = mats.cream;
  const showRoof = composition.tiers.roof;
  const hasIdentity = compositionHasAttachment(composition, "market-identity");

  makeBox(marketGroup, 0.82, 0.06, 0.74, mats.woodLight, 0, 0.03, 0, {
    outline: true,
  });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const postHeight = sz > 0 ? 0.97 : 1.035;
      makeBox(
        marketGroup,
        0.055,
        postHeight,
        0.055,
        mats.wood,
        sx * 0.31,
        0.06 + postHeight / 2,
        sz * 0.25,
        { outline: true }
      );
    }
  }
  makeBox(marketGroup, 0.72, 0.24, 0.2, mats.woodLight, 0, 0.18, 0.2, {
    outline: true,
  });

  if (showRoof) {
    const canopy = new THREE.Group();
    canopy.name = "market-canopy";
    marketGroup.add(canopy);
    const stripeCount = 6;
    const awningWidth = 0.88;
    const stripeWidth = awningWidth / stripeCount;
    for (let i = 0; i < stripeCount; i += 1) {
      const x = -awningWidth / 2 + (i + 0.5) * stripeWidth;
      makeBox(
        canopy,
        stripeWidth * 0.98,
        0.03,
        0.74,
        i % 2 === 0 ? stripeA : stripeB,
        x,
        1.07,
        0.04,
        { rotation: [0.13, 0, 0], outline: false }
      );
    }
  }

  if (hasIdentity) {
    addMesh(marketGroup, unitSphere, mats.bread, {
      position: [0.02, 0.37, 0.18],
      scale: [0.09, 0.05, 0.065],
      outline: false,
    });
  }

  appendProceduralCharmDressing(
    marketGroup,
    ctx.deps.tools,
    mats,
    resolveBuildingCharm(building.id, building.kind, building.paletteIndex),
    defaultCharmBounds("market")
  );
  return { group: marketGroup, spin: null, spinSpeed: 0 };
}