/**
 * Hero Studio previews for live procedural harbor buildings — recipe massing,
 * socket relief, charm variation and lifecycle dressing without the village mesh layer.
 */

import * as THREE from "three";

import { mergeStaticGroup } from "../batch";
import {
  BUILDING_DEFINITIONS,
  composeBuilding,
  compositionHasAttachment,
  type BuildingComposition,
  type VillageHousingTier,
} from "../buildingRegistry";
import { createHalfTimberHouse } from "../halfTimberHouse";
import {
  PROCEDURAL_STUDIO_KINDS,
  STUDIO_BUILDING_PREVIEW_KINDS,
  type ProceduralStudioKind,
  type StudioBuildingPreviewKind,
} from "./studioProceduralKinds";
import {
  buildStudioChapel,
  buildStudioLighthouse,
  buildStudioMarket,
  buildStudioWindmill,
} from "./studioSkylineBuildings";
import { buildCivicFromRecipe } from "../buildings/procedural/proceduralCivicCompose";
import {
  blendWearWithCharm,
  defaultCharmBounds,
  resolveBuildingCharm,
} from "../buildings/procedural/proceduralCharm";
import { appendProceduralCharmDressing } from "../buildings/procedural/proceduralCharmDressing";
import { appendBakeryTradeSilhouette } from "../buildings/procedural/proceduralBakeryDressing";
import {
  appendBakeryShopfront,
  appendBakeryStand,
} from "../buildings/procedural/proceduralBakeryTiers";
import {
  appendBoathouseShed,
  appendBoathouseShipyard,
  appendBoathouseSlip,
} from "../buildings/procedural/proceduralBoathouseTiers";
import {
  appendChapelHall,
  appendChapelShrine,
  appendChapelSteeple,
} from "../buildings/procedural/proceduralChapelTiers";
import {
  appendKilnBottle,
  appendKilnBrick,
  appendKilnPit,
} from "../buildings/procedural/proceduralKilnTiers";
import {
  appendMarketCart,
  appendMarketHall,
  appendMarketStall,
} from "../buildings/procedural/proceduralMarketTiers";
import {
  appendWindmillGrand,
  appendWindmillPost,
  appendWindmillTower,
} from "../buildings/procedural/proceduralWindmillTiers";
import {
  appendMillGranary,
  appendMillGreat,
  appendMillWatermill,
} from "../buildings/procedural/proceduralMillTiers";
import {
  appendSmokehouseRack,
  appendSmokehouseShed,
  appendSmokehouseTower,
} from "../buildings/procedural/proceduralSmokehouseTiers";
import {
  appendTowerLighthouseCap,
  appendTowerWatchPost,
  appendTowerWatchtower,
} from "../buildings/procedural/proceduralTowerTiers";
import {
  appendWorkshopBay,
  appendWorkshopForge,
  appendWorkshopStand,
  WORKSHOP_FORGE_SMOKE_ORIGIN,
} from "../buildings/procedural/proceduralWorkshopTiers";
import {
  appendGatehouseArch,
  appendGatehouseBarrier,
  appendGatehouseKeep,
} from "../buildings/procedural/proceduralGatehouseTiers";
import {
  appendGreenhouseBed,
  appendGreenhouseConservatory,
  appendGreenhouseGlass,
} from "../buildings/procedural/proceduralGreenhouseTiers";
import {
  appendObservatoryDome,
  appendObservatorySundial,
  appendObservatoryTower,
} from "../buildings/procedural/proceduralObservatoryTiers";
import {
  appendTownHallClocktower,
  appendTownHallGuildhall,
  appendTownHallPost,
} from "../buildings/procedural/proceduralTownHallTiers";
import {
  appendWeaverDyeShed,
  appendWeaverGuild,
  appendWeaverLoom,
} from "../buildings/procedural/proceduralWeaverTiers";
import {
  appendWellBathhouse,
  appendWellHouse,
  appendWellStone,
} from "../buildings/procedural/proceduralWellTiers";
import type { VillageTradeTier } from "../placements";
import {
  HARBOR_BAKERY_RECIPE,
  HARBOR_BOATHOUSE_RECIPE,
  HARBOR_KILN_RECIPE,
  HARBOR_MILL_RECIPE,
  HARBOR_SMOKEHOUSE_RECIPE,
  HARBOR_TOWER_RECIPE,
  HARBOR_WORKSHOP_RECIPE,
  type BuildingRecipe,
} from "../buildings/procedural/proceduralRecipe";
import { dispatchRecipeSockets } from "../buildings/procedural/proceduralSocketDispatch";
import type { ResolvedBuilding } from "../resolve";
import {
  addBlueprintStakes,
  addRubbleAndOvergrowth,
  addScaffolding,
  createFireOverlay,
  type BuildingLifecycleState,
  type FireOverlayInstance,
  type StateBounds,
} from "../stateParts";
import { createStudioCraftContext, type StudioCraftContext } from "./studioCraftContext";
import { tickProceduralSway } from "../buildings/procedural/proceduralSway";
import type { ProceduralBuildResult } from "../buildings/procedural/proceduralCivicCompose";

export {
  PROCEDURAL_STUDIO_KINDS,
  STUDIO_BUILDING_PREVIEW_KINDS,
  STUDIO_SKYLINE_KINDS,
} from "./studioProceduralKinds";
export type {
  ProceduralStudioKind,
  StudioBuildingPreviewKind,
  StudioSkylineKind,
} from "./studioProceduralKinds";

export interface StudioProceduralOptions {
  seed: number;
  paletteIndex: number;
  housingTier: VillageHousingTier;
  /** Trade ladder tier; defaults to 2 (brick-and-mortar). */
  tradeTier?: VillageTradeTier;
  state: BuildingLifecycleState;
}

export interface StudioProceduralBuildingInstance {
  group: THREE.Group;
  update(elapsed: number, dt: number, duskFactor: number): void;
  dispose(): void;
}

function stringHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function studioBuildingId(
  kind: StudioBuildingPreviewKind,
  seed: number
): string {
  return `studio-${kind}-${seed}`;
}

function resolvedStudioBuilding(
  kind: StudioBuildingPreviewKind,
  options: StudioProceduralOptions
): ResolvedBuilding {
  const id = studioBuildingId(kind, options.seed);
  return {
    id,
    x: options.seed % 24,
    z: Math.imul(options.seed, 7) % 24,
    height: 0.42,
    kind,
    facing: 0,
    paletteIndex: Math.max(0, options.paletteIndex | 0),
    baseElevation: 0,
    housingTier: options.housingTier,
    tradeTier: options.tradeTier ?? 2,
  };
}

function recipeForKind(kind: ProceduralStudioKind): BuildingRecipe | null {
  switch (kind) {
    case "workshop":
      return HARBOR_WORKSHOP_RECIPE;
    case "boathouse":
      return HARBOR_BOATHOUSE_RECIPE;
    case "mill":
      return HARBOR_MILL_RECIPE;
    case "smokehouse":
      return HARBOR_SMOKEHOUSE_RECIPE;
    case "kiln":
      return HARBOR_KILN_RECIPE;
  }
  return null;
}

function addStudioGround(
  parent: THREE.Group,
  ctx: StudioCraftContext,
  bounds: StateBounds
): void {
  const pad = Math.max(bounds.width, bounds.depth) * 0.72 + 0.35;
  const ground = ctx.deps.tools.makeBox(
    parent,
    pad,
    0.04,
    pad * 0.92,
    ctx.kit.apron,
    0,
    -0.02,
    0,
    { outline: true, batter: 0.02, receiveShadow: true, castShadow: false }
  );
  ground.name = "studio-ground";
}

function buildStudioTower(
  ctx: StudioCraftContext,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder, makeCone } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const towerGroup = new THREE.Group();
  const roof = ctx.roofFor(building.paletteIndex);
  const showRoof = composition.tiers.roof;
  const wall =
    building.paletteIndex % 3 === 0 ? mats.warmStone : mats.cream;

  makeCylinder(towerGroup, 0.3, 0.33, 0.24, 10, mats.stone, 0, 0.12, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(towerGroup, 0.22, 0.26, 1.92, 10, wall, 0, 1.2, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(towerGroup, 0.235, 0.25, 0.07, 10, mats.wood, 0, 2.12, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(towerGroup, 0.255, 0.265, 0.07, 10, mats.stone, 0, 2.165, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  if (showRoof) {
    makeCone(towerGroup, 0.22, 0.42, 10, roof, 0, 2.37, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    addMesh(towerGroup, unitSphere, mats.ochre, {
      position: [0, 2.6, 0],
      scale: 0.045,
      outline: false,
    });
  }

  const towerCharm = resolveBuildingCharm(
    building.id,
    building.kind,
    building.paletteIndex
  );
  const towerLayout = {
    bodyWidth: 0.52,
    bodyDepth: 0.52,
    frontZ: 0.255,
    eaveY: 2.12,
    roofWidth: 0.44,
    roofHeight: 0.42,
    roofDepth: 0.44,
    chimneyX: 0,
  };
  dispatchRecipeSockets(
    towerGroup,
    ctx.kit,
    HARBOR_TOWER_RECIPE,
    towerLayout,
    {
      seed: stringHash(`${building.id}:tower-sockets`),
      hasLeadedWindows: true,
      showRoof,
      showUpperTimber: showRoof,
    }
  );

  if (showRoof && compositionHasAttachment(composition, "tower-identity")) {
    const merlonCount = 8;
    for (let i = 0; i < merlonCount; i += 1) {
      const angle = (i / merlonCount) * Math.PI * 2;
      makeBox(
        towerGroup,
        0.075,
        0.115,
        0.058,
        i % 2 === 0 ? mats.stone : mats.warmStone,
        Math.cos(angle) * 0.262,
        2.215,
        Math.sin(angle) * 0.262,
        { outline: true, seed: deps.nextSketchSeed() }
      );
    }
  }

  appendProceduralCharmDressing(
    towerGroup,
    deps.tools,
    deps.mats,
    towerCharm,
    defaultCharmBounds("tower")
  );
  return { group: towerGroup, spin: null, spinSpeed: 0 };
}

function buildStudioBakery(
  ctx: StudioCraftContext,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeGableRoof } = deps.tools;
  const { mats } = deps;
  const { addChimneyCrown } = ctx.cottageTools;
  const bakeryGroup = new THREE.Group();
  const tradeTier = composition.tradeTier ?? 2;
  const roof =
    building.paletteIndex % 2 === 0 ? mats.roofTerracotta : mats.thatch;
  const hasIdentity = compositionHasAttachment(composition, "bakery-identity");
  const showRoof = composition.tiers.roof;
  const bakeryCharm = resolveBuildingCharm(
    building.id,
    building.kind,
    building.paletteIndex
  );
  if (tradeTier === 1) {
    appendBakeryStand(
      bakeryGroup,
      {
        makeBox,
        addMesh: deps.addMesh,
        addCrate: deps.addCrate,
        addChimneyCrown,
        unitSphere: deps.unitSphere,
      },
      mats,
      bakeryCharm
    );
    appendProceduralCharmDressing(
      bakeryGroup,
      deps.tools,
      deps.mats,
      bakeryCharm,
      defaultCharmBounds("bakery")
    );
    return { group: bakeryGroup, spin: null, spinSpeed: 0 };
  }

  makeBox(bakeryGroup, 0.78, 0.1, 0.7, mats.stone, 0, 0.05, 0, {
    outline: true,
    batter: 0.08,
    belly: 0.025,
  });
  makeBox(bakeryGroup, 0.7, 0.48, 0.62, mats.cream, 0, 0.34, 0, {
    outline: true,
    batter: 0.055,
    belly: 0.025,
  });
  if (showRoof) {
    makeGableRoof(bakeryGroup, 0.86, 0.42, 0.76, roof, 0, 0.58, 0, {
      harborTrim: true,
      seed: stringHash(`${building.id}:bakery-roof`),
      charm: bakeryCharm,
    });
  }
  const bakeryLayout = {
    bodyWidth: 0.7,
    bodyDepth: 0.62,
    frontZ: 0.31,
    eaveY: 0.58,
    roofWidth: 0.86,
    roofHeight: 0.42,
    roofDepth: 0.76,
    chimneyX: 0.2,
  };
  dispatchRecipeSockets(
    bakeryGroup,
    ctx.kit,
    HARBOR_BAKERY_RECIPE,
    bakeryLayout,
    {
      seed: stringHash(`${building.id}:bakery-sockets`),
      hasLeadedWindows: hasIdentity,
      showRoof,
      showUpperTimber: showRoof,
    }
  );
  appendBakeryTradeSilhouette(
    bakeryGroup,
  { makeBox, addChimneyCrown },
    mats,
    showRoof,
    { detailedChimney: hasIdentity }
  );
  if (compositionHasAttachment(composition, "bakery-shopfront")) {
    appendBakeryShopfront(
      bakeryGroup,
      {
        makeBox,
        addMesh: deps.addMesh,
        addChimneyCrown,
        unitSphere: deps.unitSphere,
      },
      mats,
      showRoof
    );
  }

  appendProceduralCharmDressing(
    bakeryGroup,
    deps.tools,
    deps.mats,
    bakeryCharm,
    defaultCharmBounds("bakery")
  );
  return { group: bakeryGroup, spin: null, spinSpeed: 0 };
}

function measureBounds(root: THREE.Group): StateBounds {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  return {
    width: Math.max(0.32, size.x),
    depth: Math.max(0.32, size.z),
    groundHeight: Math.min(0.42, Math.max(0.16, size.y * 0.2)),
    totalHeight: Math.max(0.42, size.y),
  };
}

function applyLifecycleDressing(
  root: THREE.Group,
  kit: StudioCraftContext["kit"],
  composition: BuildingComposition,
  bounds: StateBounds,
  seed: number
): FireOverlayInstance | null {
  if (compositionHasAttachment(composition, "scaffolding")) {
    addScaffolding(root, kit, bounds, seed + 17);
  }
  if (compositionHasAttachment(composition, "ruin-rubble")) {
    addRubbleAndOvergrowth(root, kit, bounds, seed + 91);
  }
  if (compositionHasAttachment(composition, "blueprint-stakes")) {
    addBlueprintStakes(root, kit, bounds, seed + 53);
  }
  let fireOverlay: FireOverlayInstance | null = null;
  if (compositionHasAttachment(composition, "fire-overlay")) {
    fireOverlay = createFireOverlay(bounds, seed + 127);
    root.add(fireOverlay.group);
  }
  return fireOverlay;
}

function buildStudioWorkshop(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const { addChimneyCrown } = ctx.cottageTools;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  if (tradeTier === 1) {
    group.name = "studio-workshop-tier1";
    appendWorkshopStand(group, { makeBox }, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isForge = tradeTier === 3;
  group.name = isForge ? "studio-workshop-tier3" : "studio-workshop-tier2";
  appendWorkshopBay(group, { makeBox }, mats, composition.tiers.roof);
  if (isForge) {
    appendWorkshopForge(
      group,
      { makeBox, addMesh, addChimneyCrown, unitSphere },
      mats,
      composition.tiers.roof
    );
    return {
      group,
      spin: null,
      spinSpeed: 0,
      smokeOrigin: WORKSHOP_FORGE_SMOKE_ORIGIN,
    };
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioBoathouse(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-boathouse-tier1";
    appendBoathouseSlip(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isShipyard = tradeTier === 3;
  group.name = isShipyard ? "studio-boathouse-tier3" : "studio-boathouse-tier2";
  appendBoathouseShed(group, tools, mats, composition.tiers.roof);
  if (isShipyard) {
    appendBoathouseShipyard(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioMill(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-mill-tier1";
    appendMillGranary(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isGreat = tradeTier === 3;
  group.name = isGreat ? "studio-mill-tier3" : "studio-mill-tier2";
  appendMillWatermill(group, tools, mats, composition.tiers.roof);
  const wheel = group.getObjectByName("mill-waterwheel") ?? null;
  if (isGreat) {
    appendMillGreat(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: wheel, spinSpeed: wheel ? 1.15 : 0 };
}

function buildStudioTowerTiered(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-tower-tier1";
    appendTowerWatchPost(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isLighthouse = tradeTier === 3;
  group.name = isLighthouse ? "studio-tower-tier3" : "studio-tower-tier2";
  appendTowerWatchtower(group, tools, mats, composition.tiers.roof);
  if (isLighthouse) {
    appendTowerLighthouseCap(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioSmokehouse(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const { addChimneyCrown } = ctx.cottageTools;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, addMesh, addChimneyCrown, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-smokehouse-tier1";
    appendSmokehouseRack(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isTower = tradeTier === 3;
  group.name = isTower ? "studio-smokehouse-tier3" : "studio-smokehouse-tier2";
  appendSmokehouseShed(group, tools, mats, composition.tiers.roof);
  if (isTower) {
    appendSmokehouseTower(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioKiln(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const { addChimneyCrown } = ctx.cottageTools;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, addChimneyCrown, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-kiln-tier1";
    appendKilnPit(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isBottle = tradeTier === 3;
  group.name = isBottle ? "studio-kiln-tier3" : "studio-kiln-tier2";
  appendKilnBrick(group, tools, mats, composition.tiers.roof);
  if (isBottle) {
    appendKilnBottle(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioChapelTiered(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-chapel-tier1";
    appendChapelShrine(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isSteeple = tradeTier === 3;
  group.name = isSteeple ? "studio-chapel-tier3" : "studio-chapel-tier2";
  appendChapelHall(group, tools, mats, composition.tiers.roof);
  if (isSteeple) {
    appendChapelSteeple(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioMarketTiered(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-market-tier1";
    appendMarketCart(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isHall = tradeTier === 3;
  group.name = isHall ? "studio-market-tier3" : "studio-market-tier2";
  appendMarketStall(group, tools, mats, composition.tiers.roof);
  if (isHall) {
    appendMarketHall(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioWindmillTiered(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-windmill-tier1";
    appendWindmillPost(group, tools, mats);
    const sails = group.getObjectByName("windmill-sails") ?? null;
    return { group, spin: sails, spinSpeed: sails ? 0.9 : 0 };
  }
  const isGrand = tradeTier === 3;
  group.name = isGrand ? "studio-windmill-tier3" : "studio-windmill-tier2";
  appendWindmillTower(group, tools, mats, composition.tiers.roof);
  const sails = group.getObjectByName("windmill-sails") ?? null;
  if (isGrand) {
    appendWindmillGrand(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: sails, spinSpeed: sails ? 0.9 : 0 };
}

function buildStudioGatehouse(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-gatehouse-tier1";
    appendGatehouseBarrier(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isKeep = tradeTier === 3;
  group.name = isKeep ? "studio-gatehouse-tier3" : "studio-gatehouse-tier2";
  appendGatehouseArch(group, tools, mats, composition.tiers.roof);
  if (isKeep) {
    appendGatehouseKeep(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioGreenhouse(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-greenhouse-tier1";
    appendGreenhouseBed(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isConservatory = tradeTier === 3;
  group.name = isConservatory
    ? "studio-greenhouse-tier3"
    : "studio-greenhouse-tier2";
  appendGreenhouseGlass(group, tools, mats, composition.tiers.roof);
  if (isConservatory) {
    appendGreenhouseConservatory(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioObservatory(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-observatory-tier1";
    appendObservatorySundial(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isDome = tradeTier === 3;
  group.name = isDome ? "studio-observatory-tier3" : "studio-observatory-tier2";
  appendObservatoryTower(group, tools, mats, composition.tiers.roof);
  if (isDome) {
    appendObservatoryDome(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioTownHall(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-townHall-tier1";
    appendTownHallPost(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isClocktower = tradeTier === 3;
  group.name = isClocktower ? "studio-townHall-tier3" : "studio-townHall-tier2";
  appendTownHallGuildhall(group, tools, mats, composition.tiers.roof);
  if (isClocktower) {
    appendTownHallClocktower(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioWeaver(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-weaver-tier1";
    appendWeaverLoom(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isGuild = tradeTier === 3;
  group.name = isGuild ? "studio-weaver-tier3" : "studio-weaver-tier2";
  appendWeaverDyeShed(group, tools, mats, composition.tiers.roof);
  if (isGuild) {
    appendWeaverGuild(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildStudioWell(
  ctx: StudioCraftContext,
  _building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  const { deps } = ctx;
  const { makeBox, makeCylinder } = deps.tools;
  const { mats, addMesh, unitSphere } = deps;
  const tradeTier = composition.tradeTier ?? 2;
  const group = new THREE.Group();
  const tools = { makeBox, makeCylinder, addMesh, unitSphere };
  if (tradeTier === 1) {
    group.name = "studio-well-tier1";
    appendWellStone(group, tools, mats);
    return { group, spin: null, spinSpeed: 0 };
  }
  const isBathhouse = tradeTier === 3;
  group.name = isBathhouse ? "studio-well-tier3" : "studio-well-tier2";
  appendWellHouse(group, tools, mats, composition.tiers.roof);
  if (isBathhouse) {
    appendWellBathhouse(group, tools, mats, composition.tiers.roof);
  }
  return { group, spin: null, spinSpeed: 0 };
}

function buildMesh(
  ctx: StudioCraftContext,
  kind: StudioBuildingPreviewKind,
  building: ResolvedBuilding,
  composition: BuildingComposition
): ProceduralBuildResult {
  if (kind === "workshop") {
    return buildStudioWorkshop(ctx, building, composition);
  }
  if (kind === "boathouse") {
    return buildStudioBoathouse(ctx, building, composition);
  }
  if (kind === "mill") {
    return buildStudioMill(ctx, building, composition);
  }
  if (kind === "tower") {
    return buildStudioTowerTiered(ctx, building, composition);
  }
  if (kind === "smokehouse") {
    return buildStudioSmokehouse(ctx, building, composition);
  }
  if (kind === "kiln") {
    return buildStudioKiln(ctx, building, composition);
  }
  if (kind === "gatehouse") {
    return buildStudioGatehouse(ctx, building, composition);
  }
  if (kind === "greenhouse") {
    return buildStudioGreenhouse(ctx, building, composition);
  }
  if (kind === "observatory") {
    return buildStudioObservatory(ctx, building, composition);
  }
  if (kind === "townHall") {
    return buildStudioTownHall(ctx, building, composition);
  }
  if (kind === "weaver") {
    return buildStudioWeaver(ctx, building, composition);
  }
  if (kind === "well") {
    return buildStudioWell(ctx, building, composition);
  }
  const recipe = recipeForKind(kind as ProceduralStudioKind);
  if (recipe) {
    return buildCivicFromRecipe(recipe, ctx.deps, building, composition);
  }
  if (kind === "bakery") {
    return buildStudioBakery(ctx, building, composition);
  }
  if (kind === "chapel") {
    return buildStudioChapelTiered(ctx, building, composition);
  }
  if (kind === "windmill") {
    return buildStudioWindmillTiered(ctx, building, composition);
  }
  if (kind === "lighthouse") {
    return buildStudioLighthouse(ctx, building, composition);
  }
  if (kind === "market") {
    return buildStudioMarketTiered(ctx, building, composition);
  }
  throw new Error(`studioProceduralBuilding: unsupported kind "${kind}"`);
}

export function createStudioProceduralBuilding(
  kind: StudioBuildingPreviewKind,
  options: StudioProceduralOptions
): StudioProceduralBuildingInstance {
  const ctx = createStudioCraftContext(options.seed);
  const building = resolvedStudioBuilding(kind, options);
  const charm = resolveBuildingCharm(
    building.id,
    building.kind,
    building.paletteIndex
  );
  const composition = composeBuilding(BUILDING_DEFINITIONS[kind], {
    state: options.state,
    wear: blendWearWithCharm(undefined, charm),
    season: "bloom",
    scope: "live",
    housingTier: options.housingTier,
    tradeTier: options.tradeTier ?? 2,
  });

  const root = new THREE.Group();
  root.name = `studio-procedural-${kind}`;

  if (kind === "inn") {
    const house = createHalfTimberHouse({
      seed: stringHash(building.id),
      kit: ctx.kit,
      composition,
      housingTier: composition.housingTier,
      roofMaterial: ctx.kit.terracottaRoof,
      porchSide: "right",
      includeBase: false,
      lifecycleDressing: false,
      liveScale: true,
      rootName: "live-inn",
      mergeStatic: true,
    });
    root.add(house.group);
    const bounds = measureBounds(house.group);
    addStudioGround(root, ctx, bounds);
    const fireOverlay = applyLifecycleDressing(
      root,
      ctx.kit,
      composition,
      bounds,
      stringHash(building.id)
    );
    return {
      group: root,
      update(elapsed: number, _dt: number, duskFactor: number) {
        const dusk = Math.min(1, Math.max(0, duskFactor));
        house.update(elapsed, dusk);
        fireOverlay?.update(elapsed);
      },
      dispose() {
        house.dispose();
        fireOverlay?.dispose();
        ctx.dispose();
      },
    };
  }

  const built = buildMesh(ctx, kind, building, composition);
  root.add(built.group);

  const bounds = measureBounds(built.group);
  addStudioGround(root, ctx, bounds);

  const fireOverlay = applyLifecycleDressing(
    root,
    ctx.kit,
    composition,
    bounds,
    stringHash(building.id)
  );

  mergeStaticGroup(root);

  const spin = built.spin;
  const spinSpeed = built.spinSpeed;
  const smoke = built.smoke;
  const smokeOrigin = built.smokeOrigin;
  const sway = built.sway;

  const update = (elapsed: number, dt: number, duskFactor: number): void => {
    const dusk = Math.min(1, Math.max(0, duskFactor));
    ctx.kit.setDusk(dusk);
    const flicker = 1 + Math.sin(elapsed * 2.3) * 0.025;
    ctx.kit.windowGlass.emissiveIntensity *= flicker;

    if (spin && spinSpeed > 0) {
      spin.rotation.z += dt * spinSpeed;
    }
    if (sway) {
      tickProceduralSway(sway, elapsed, true);
    }
    if (smoke && smokeOrigin) {
      for (const puff of smoke) {
        const t = (elapsed * 0.17 + puff.phase) % 1;
        const rise = t * 0.56;
        const drift = Math.pow(t, 1.35);
        puff.mesh.position.set(
          smokeOrigin[0] + drift * 0.02,
          smokeOrigin[1] + rise,
          smokeOrigin[2] - drift * 0.03
        );
        const scale = 0.04 + drift * 0.14;
        puff.mesh.scale.setScalar(scale);
        const mat = puff.mesh.material as THREE.Material & {
          opacity?: number;
        };
        if (typeof mat.opacity === "number") {
          mat.opacity = (0.28 - dusk * 0.06) * (1 - t * 0.55);
        }
      }
    }
    fireOverlay?.update(elapsed);
  };

  return {
    group: root,
    update,
    dispose() {
      fireOverlay?.dispose();
      ctx.dispose();
    },
  };
}
