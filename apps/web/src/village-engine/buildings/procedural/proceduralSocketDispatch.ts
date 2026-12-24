/**
 * Maps recipe part sockets onto shared architectural parts (`parts.ts`).
 *
 * Massing stays in `proceduralCompose.ts`; relief, doors, windows and chimneys
 * mount here so live buildings share the Hero Craft bar without Studio imports.
 */

import * as THREE from "three";

import type { VillageMaterialKit } from "../../kit";
import {
  addArchedDoor,
  addChimneyStack,
  addCornerQuoins,
  addHalfTimberFrame,
  addLeadedWindow,
} from "../../parts";
import type { HarborCottageLayout } from "./proceduralCompose";
import type { BuildingRecipe, HousingTierDelta, PartSocket } from "./proceduralRecipe";
import {
  recipeForTier,
  socketKey,
  type PartSocketFace,
} from "./proceduralRecipe";

export interface RecipeSocketDispatchOptions {
  seed: number;
  hasLeadedWindows: boolean;
  showRoof: boolean;
  showUpperTimber: boolean;
  ruined?: boolean;
  housingTier?: "cottage" | HousingTierDelta;
}

export interface RecipeSocketDispatchResult {
  chimneySmokeOrigin?: readonly [number, number, number];
}

function nextDerivedSeed(seed: number, salt: number): number {
  return (Math.imul(seed ^ salt, 1103515245) + 12345) & 0x7fffffff;
}

export function resolveActiveSockets(
  recipe: BuildingRecipe,
  tier: "cottage" | HousingTierDelta,
  options: Pick<
    RecipeSocketDispatchOptions,
    "hasLeadedWindows" | "showRoof" | "showUpperTimber"
  >
): PartSocket[] {
  const tierRecipe = recipeForTier(recipe, tier);
  const delta =
    tier !== "cottage"
      ? recipe.tierDeltas?.find((entry) => entry.tier === tier)
      : undefined;
  const enableOnly = new Set(delta?.enableSockets ?? []);

  return tierRecipe.sockets.filter((socket) => {
    if (socket.kind === "leaded-window" && !options.hasLeadedWindows) {
      return false;
    }
    if (socket.kind === "chimney" && !options.showRoof) {
      return false;
    }
    if (socket.kind === "leaded-window" && socket.v > 0.72 && tier === "cottage") {
      return false;
    }
    if (
      socket.kind === "leaded-window" &&
      socket.v > 0.72 &&
      tier !== "cottage" &&
      enableOnly.size > 0 &&
      !enableOnly.has(socketKey(socket))
    ) {
      return false;
    }
    if (socket.kind === "half-timber") {
      if (!options.showUpperTimber) return false;
    }
    return true;
  });
}

function facePlacement(
  face: PartSocketFace,
  layout: HarborCottageLayout,
  u: number,
  v: number
): { x: number; y: number; z: number; rotationY: number } {
  const { bodyWidth, bodyDepth, frontZ } = layout;
  const inset = 0.018;
  switch (face) {
    case "front":
      return { x: u, y: v, z: frontZ + inset, rotationY: 0 };
    case "back":
      return { x: u, y: v, z: -(frontZ + inset), rotationY: Math.PI };
    case "left":
      return {
        x: -(bodyWidth / 2 + inset),
        y: v,
        z: u,
        rotationY: -Math.PI / 2,
      };
    case "right":
      return {
        x: bodyWidth / 2 + inset,
        y: v,
        z: u,
        rotationY: Math.PI / 2,
      };
    case "top":
      return { x: u, y: layout.eaveY + inset, z: 0, rotationY: 0 };
    case "ridge":
      return {
        x: u,
        y: layout.eaveY + layout.roofHeight * 0.92,
        z: 0,
        rotationY: 0,
      };
    default:
      return { x: u, y: v, z: frontZ + inset, rotationY: 0 };
  }
}

export interface CivicSocketBounds {
  bodyWidth: number;
  bodyDepth: number;
  frontZ: number;
  eaveY: number;
  roofHeight: number;
  chimneyX?: number;
  chimneyY?: number;
}

export function dispatchCivicRecipeSockets(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  recipe: BuildingRecipe,
  bounds: CivicSocketBounds,
  options: RecipeSocketDispatchOptions
): RecipeSocketDispatchResult {
  return dispatchRecipeSockets(parent, kit, recipe, bounds, options);
}

export function dispatchRecipeSockets(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  recipe: BuildingRecipe,
  layout: HarborCottageLayout | CivicSocketBounds,
  options: RecipeSocketDispatchOptions
): RecipeSocketDispatchResult {
  const tier = options.housingTier ?? "cottage";
  const sockets = resolveActiveSockets(recipe, tier, options);
  let chimneySmokeOrigin: readonly [number, number, number] | undefined;
  let seedCursor = options.seed | 0;

  const partRoot = new THREE.Group();
  partRoot.name = "recipe-sockets";
  parent.add(partRoot);

  const scale = layout.bodyWidth / 0.66;
  const depthScale = layout.bodyDepth / 0.6;

  for (const socket of sockets) {
    const partSeed = nextDerivedSeed(seedCursor, sockets.indexOf(socket));
    seedCursor = partSeed;

    switch (socket.kind) {
      case "corner-quoins": {
        addCornerQuoins(partRoot, kit, {
          seed: partSeed,
          cornerX: layout.bodyWidth / 2 + 0.02 * scale,
          cornerZ: layout.bodyDepth / 2 + 0.02 * depthScale,
          count: layout.bodyWidth > 0.8 ? 5 : 4,
          startY: 0.14,
          stepY: 0.095,
          height: 0.088,
          thickness: 0.078 * scale,
          longLength: 0.16 * scale,
        });
        break;
      }
      case "arched-door": {
        const place = facePlacement(socket.face, layout as HarborCottageLayout, socket.u, socket.v);
        let doorWidth = 0.19 * scale;
        let doorHeight = 0.31 * scale;
        let doorBaseY = 0.1;
        if (recipe.id === "harbor-mill") {
          doorWidth = 0.14;
          doorHeight = 0.29;
        } else if (recipe.id === "harbor-kiln") {
          doorWidth = 0.18;
          doorHeight = 0.22;
          doorBaseY = 0.18;
        } else if (recipe.id === "harbor-tower") {
          doorWidth = 0.14;
          doorHeight = 0.32;
        } else if (recipe.id === "harbor-bakery") {
          doorWidth = 0.16;
          doorHeight = 0.28;
        }
        addArchedDoor(partRoot, kit, {
          seed: partSeed,
          x: place.x,
          y: 0,
          z: place.z,
          width: doorWidth,
          height: doorHeight,
          baseY: doorBaseY,
          rotationY: place.rotationY,
          openAngle: options.ruined ? 0.28 : 0,
          damaged: options.ruined,
        });
        break;
      }
      case "leaded-window": {
        const place = facePlacement(socket.face, layout as HarborCottageLayout, socket.u, socket.v);
        const shutter = (partSeed % 5) < 2;
        let winW = 0.13 * scale;
        let winH = 0.14 * scale;
        if (recipe.id === "harbor-mill" || recipe.id === "harbor-tower") {
          winW = 0.09;
          winH = 0.11;
        } else if (recipe.id === "harbor-bakery" && socket.face === "front" && socket.u > 0.1) {
          winW = 0.2;
          winH = 0.17;
        }
        addLeadedWindow(partRoot, kit, {
          seed: partSeed,
          x: place.x,
          y: place.y,
          z: place.z,
          width: winW,
          height: winH,
          rotationY: place.rotationY,
          shutters: shutter,
        });
        break;
      }
      case "half-timber": {
        const civicHalfTimber: Record<
          string,
          { height: number; depth: number; baseY: number }
        > = {
          "harbor-workshop": { height: 0.46, depth: layout.bodyDepth, baseY: 0.38 },
          "harbor-boathouse": { height: 0.52, depth: layout.bodyDepth, baseY: 0.42 },
          "harbor-smokehouse": {
            height: 0.34,
            depth: layout.bodyDepth * 0.78,
            baseY: 0.1,
          },
          "harbor-bakery": { height: 0.48, depth: layout.bodyDepth, baseY: 0.1 },
        };
        const civic = civicHalfTimber[recipe.id];
        if (civic) {
          addHalfTimberFrame(partRoot, kit, {
            seed: partSeed,
            width: layout.bodyWidth,
            ...civic,
          });
          break;
        }
        const housing = layout as HarborCottageLayout;
        const isLonghouse = housing.bodyWidth > 0.8;
        const upperWidth = housing.bodyWidth + 0.06;
        const upperDepth = housing.bodyDepth + 0.06;
        const bodyTop = 0.12 + 0.54;
        addHalfTimberFrame(partRoot, kit, {
          seed: partSeed,
          width: upperWidth,
          height: 0.4,
          depth: upperDepth,
          baseY: bodyTop,
        });
        break;
      }
      case "chimney": {
        const place = facePlacement(
          socket.face,
          layout as HarborCottageLayout,
          socket.u,
          socket.v
        );
        const chimneyX =
          "chimneyX" in layout && layout.chimneyX !== undefined
            ? layout.chimneyX
            : place.x;
        const baseY = layout.eaveY + 0.06;
        const { emitterY } = addChimneyStack(partRoot, kit, {
          seed: partSeed,
          x: chimneyX,
          z: -0.1 * depthScale,
          baseY,
          height: 0.26 * scale,
          width: 0.1 * scale,
          depth: 0.095 * scale,
          potHeight: 0.11 * scale,
          smokeCount: 0,
        });
        chimneySmokeOrigin = [chimneyX, emitterY, -0.1 * depthScale];
        break;
      }
      default:
        break;
    }
  }

  return { chimneySmokeOrigin };
}