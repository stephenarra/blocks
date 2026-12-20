import {
  VILLAGE_GRID_SIZE,
  getTileAt,
  isInVillageBounds,
  tileKey,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

export type EmergentCottageRole =
  | "bakery"
  | "herbalist"
  | "miller_cottage"
  | "boathouse"
  | "lantern_keeper"
  | "weaver"
  | "hearth_home";

export type UrbanPropKind =
  | "hedge"
  | "bench"
  | "flower_bed"
  | "woodpile"
  | "laundry_line"
  | "bunting"
  | "dock_goods"
  | "flower_box"
  | "lantern_post";

export type LivingFabricStance = "safety" | "becoming" | "balanced";

export interface UrbanProp {
  id: string;
  kind: UrbanPropKind;
  gx: number;
  gz: number;
  dir: 0 | 1 | 2 | 3;
  stance: LivingFabricStance;
  variant: string;
  targetGx?: number;
  targetGz?: number;
}

export interface PocketPark {
  id: string;
  cells: { gx: number; gz: number }[];
  stance: LivingFabricStance;
}

export interface LivingFabricPlan {
  cottageRoles: Record<string, EmergentCottageRole>;
  pocketParks: PocketPark[];
  props: UrbanProp[];
}

const CARDINAL_DIRS: readonly { dir: 0 | 1 | 2 | 3; dx: number; dz: number }[] = [
  { dir: 0, dx: 0, dz: -1 }, // North
  { dir: 1, dx: 1, dz: 0 },  // East
  { dir: 2, dx: 0, dz: 1 },  // South
  { dir: 3, dx: -1, dz: 0 }, // West
];

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function evaluateLocalStance(
  world: VillageWorld,
  buildingByKey: Map<string, VillageBuilding>,
  cells: readonly { gx: number; gz: number }[],
  width: number,
  height: number
): LivingFabricStance {
  const visited = new Set<string>();
  let safetyScore = 0;
  let becomingScore = 0;

  for (const cell of cells) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cell.gx + dx;
        const nz = cell.gz + dz;
        if (!isInVillageBounds(nx, nz, width, height)) continue;
        const key = tileKey(nx, nz);
        if (visited.has(key)) continue;
        visited.add(key);

        const tile = getTileAt(world, nx, nz);
        const building = buildingByKey.get(key);

        if (tile.hasWall) safetyScore += 2;
        if (tile.foliage === "trees") safetyScore += 1;
        if (building?.kind === "tower") safetyScore += 1;

        if (tile.terrain === "water" && tile.hasPath) becomingScore += 2;
        if (building?.kind === "market") becomingScore += 2;
        if (tile.foliage === "flowers") becomingScore += 1;
        if (tile.hasPath && tile.terrain !== "water") becomingScore += 1;
      }
    }
  }

  if (safetyScore > becomingScore) return "safety";
  if (becomingScore > safetyScore) return "becoming";
  return "balanced";
}

function deriveCottageRole(
  world: VillageWorld,
  building: VillageBuilding,
  buildingByKey: Map<string, VillageBuilding>,
  width: number,
  height: number
): EmergentCottageRole {
  let nearMill = false;
  let nearWater = false;
  let nearMarket = false;
  let nearFlowers = false;
  let nearTowerOrBridge = false;

  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = building.gx + dx;
      const nz = building.gz + dz;
      if (!isInVillageBounds(nx, nz, width, height)) continue;

      const tile = getTileAt(world, nx, nz);
      const neighborBuilding = buildingByKey.get(tileKey(nx, nz));

      if (neighborBuilding?.kind === "mill") nearMill = true;
      if (tile.terrain === "water") {
        nearWater = true;
        if (tile.hasPath) nearTowerOrBridge = true;
      }
      if (neighborBuilding?.kind === "market") nearMarket = true;
      if (tile.foliage === "flowers") nearFlowers = true;
      if (neighborBuilding?.kind === "tower") nearTowerOrBridge = true;
    }
  }

  if (nearMill) return "miller_cottage";
  if (nearWater) return "boathouse";
  if (nearMarket) {
    const roll = hashSeed(`${world.seed}:${building.id}:market_role`);
    return roll % 2 === 0 ? "bakery" : "weaver";
  }
  if (nearFlowers) return "herbalist";
  if (nearTowerOrBridge) return "lantern_keeper";
  return "hearth_home";
}

function buildingDoorFacesCell(
  building: VillageBuilding,
  targetGx: number,
  targetGz: number
): boolean {
  const dir = CARDINAL_DIRS[building.rotation];
  if (!dir) return false;
  return building.gx + dir.dx === targetGx && building.gz + dir.dz === targetGz;
}

export function evaluateLivingFabric(world: VillageWorld): LivingFabricPlan {
  const width = world.width || VILLAGE_GRID_SIZE;
  const height = world.height || VILLAGE_GRID_SIZE;

  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const buildingByKey = new Map<string, VillageBuilding>();
  for (const building of buildings) {
    buildingByKey.set(tileKey(building.gx, building.gz), building);
  }

  // 1. Emergent Cottage Roles
  const cottageRoles: Record<string, EmergentCottageRole> = {};
  for (const building of buildings) {
    if (building.kind !== "cottage") continue;
    cottageRoles[building.id] = deriveCottageRole(
      world,
      building,
      buildingByKey,
      width,
      height
    );
  }

  const pocketParks: PocketPark[] = [];
  const props: UrbanProp[] = [];

  // 2. Pocket Parks & Nooks
  const isOpenMeadow = (gx: number, gz: number): boolean => {
    if (!isInVillageBounds(gx, gz, width, height)) return false;
    const key = tileKey(gx, gz);
    if (buildingByKey.has(key)) return false;
    const tile = getTileAt(world, gx, gz);
    return (
      tile.terrain === "meadow" &&
      !tile.hasWall &&
      !tile.hasPath &&
      tile.foliage !== "trees"
    );
  };

  const visitedOpen = new Set<string>();
  for (let gz = 0; gz < height; gz++) {
    for (let gx = 0; gx < width; gx++) {
      const startKey = tileKey(gx, gz);
      if (visitedOpen.has(startKey) || !isOpenMeadow(gx, gz)) continue;

      const component: { gx: number; gz: number }[] = [];
      const componentKeys = new Set<string>();
      const queue: { gx: number; gz: number }[] = [{ gx, gz }];
      visitedOpen.add(startKey);
      componentKeys.add(startKey);

      while (queue.length > 0) {
        const current = queue.shift()!;
        component.push(current);
        for (const { dx, dz } of CARDINAL_DIRS) {
          const nx = current.gx + dx;
          const nz = current.gz + dz;
          const nKey = tileKey(nx, nz);
          if (visitedOpen.has(nKey) || !isOpenMeadow(nx, nz)) continue;
          visitedOpen.add(nKey);
          componentKeys.add(nKey);
          queue.push({ gx: nx, gz: nz });
        }
      }

      if (component.length < 1 || component.length > 4) continue;

      component.sort((a, b) => (a.gz !== b.gz ? a.gz - b.gz : a.gx - b.gx));

      let enclosedSides = 0;
      let touchesPathOrBuilding = false;
      const pathFacingEdges: {
        gx: number;
        gz: number;
        dir: 0 | 1 | 2 | 3;
        hasDoorway: boolean;
      }[] = [];

      for (const cell of component) {
        for (const { dir, dx, dz } of CARDINAL_DIRS) {
          const nx = cell.gx + dx;
          const nz = cell.gz + dz;
          if (!isInVillageBounds(nx, nz, width, height)) continue;
          const nKey = tileKey(nx, nz);
          if (componentKeys.has(nKey)) continue;

          const nTile = getTileAt(world, nx, nz);
          const nBuilding = buildingByKey.get(nKey);

          const isEnclosing =
            Boolean(nBuilding) ||
            nTile.hasPath ||
            nTile.hasWall ||
            nTile.terrain === "water";
          if (isEnclosing) enclosedSides += 1;

          if (nTile.hasPath || Boolean(nBuilding)) {
            touchesPathOrBuilding = true;
          }

          if (nTile.hasPath) {
            // Check if any building adjacent to this cell has a door facing into it
            let hasDoorway = false;
            for (const dCheck of CARDINAL_DIRS) {
              const bx = cell.gx + dCheck.dx;
              const bz = cell.gz + dCheck.dz;
              const adjBuilding = buildingByKey.get(tileKey(bx, bz));
              if (adjBuilding && buildingDoorFacesCell(adjBuilding, cell.gx, cell.gz)) {
                hasDoorway = true;
                break;
              }
            }
            pathFacingEdges.push({ gx: cell.gx, gz: cell.gz, dir, hasDoorway });
          }
        }
      }

      if (enclosedSides < 2 || !touchesPathOrBuilding) continue;

      const stance = evaluateLocalStance(world, buildingByKey, component, width, height);
      const parkId = `park_${component[0]!.gx}_${component[0]!.gz}`;
      pocketParks.push({ id: parkId, cells: component, stance });

      const anchor = component[0]!;
      const second = component[1] ?? anchor;
      const primaryDir: 0 | 1 | 2 | 3 = pathFacingEdges[0]?.dir ?? 2;

      if (stance === "safety") {
        props.push({
          id: `${parkId}_bench`,
          kind: "bench",
          gx: anchor.gx,
          gz: anchor.gz,
          dir: primaryDir,
          stance,
          variant: "stone_bench",
        });
        props.push({
          id: `${parkId}_woodpile`,
          kind: "woodpile",
          gx: second.gx,
          gz: second.gz,
          dir: primaryDir,
          stance,
          variant: "stacked_pine",
        });
      } else if (stance === "becoming") {
        props.push({
          id: `${parkId}_flower_bed`,
          kind: "flower_bed",
          gx: anchor.gx,
          gz: anchor.gz,
          dir: primaryDir,
          stance,
          variant: "wildflower_bed",
        });
        props.push({
          id: `${parkId}_bench`,
          kind: "bench",
          gx: second.gx,
          gz: second.gz,
          dir: primaryDir,
          stance,
          variant: "wooden_bench",
        });
      } else {
        props.push({
          id: `${parkId}_bench`,
          kind: "bench",
          gx: anchor.gx,
          gz: anchor.gz,
          dir: primaryDir,
          stance,
          variant: "wooden_bench",
        });
        props.push({
          id: `${parkId}_flower_bed`,
          kind: "flower_bed",
          gx: second.gx,
          gz: second.gz,
          dir: primaryDir,
          stance,
          variant: "herb_bed",
        });
      }

      // Hedges on path-facing sides for becoming/balanced parks, leaving a gap
      // on the first path connection and on any side where a door connects.
      if (stance === "becoming" || stance === "balanced") {
        let skippedEntrance = false;
        for (const edge of pathFacingEdges) {
          if (edge.hasDoorway) continue;
          if (!skippedEntrance) {
            skippedEntrance = true;
            continue;
          }
          props.push({
            id: `${parkId}_hedge_${edge.gx}_${edge.gz}_${edge.dir}`,
            kind: "hedge",
            gx: edge.gx,
            gz: edge.gz,
            dir: edge.dir,
            stance,
            variant: stance === "becoming" ? "flowering_hedge" : "trimmed_hedge",
          });
        }
      }
    }
  }

  // Each cottage gets at most one subtle prop so the cottage hero and painted
  // meadow stay the focus instead of every wall being dressed.
  const cottagePropCounts = new Map<string, number>();
  const hasCottagePropSlot = (building: VillageBuilding): boolean =>
    building.kind !== "cottage" ||
    (cottagePropCounts.get(building.id) ?? 0) < 1;
  const reserveCottageProp = (building: VillageBuilding): void => {
    if (building.kind !== "cottage") return;
    const count = cottagePropCounts.get(building.id) ?? 0;
    cottagePropCounts.set(building.id, count + 1);
  };

  // 3a. Alley Overhead (laundry_line / bunting)
  for (const b1 of buildings) {
    // Check East (+2, 0) and South (0, +2) to avoid duplicates
    const spans: readonly { dx: number; dz: number; dir: 1 | 2 }[] = [
      { dx: 2, dz: 0, dir: 1 },
      { dx: 0, dz: 2, dir: 2 },
    ];
    for (const span of spans) {
      const b2Gx = b1.gx + span.dx;
      const b2Gz = b1.gz + span.dz;
      const b2 = buildingByKey.get(tileKey(b2Gx, b2Gz));
      if (!b2) continue;

      const midGx = b1.gx + span.dx / 2;
      const midGz = b1.gz + span.dz / 2;
      if (buildingByKey.has(tileKey(midGx, midGz))) continue;
      const midTile = getTileAt(world, midGx, midGz);
      if (midTile.hasWall || midTile.terrain === "water") continue;

      const nearMarket = b1.kind === "market" || b2.kind === "market";
      if (nearMarket) {
        const cottageEndpoints = [b1, b2].filter((b) => b.kind === "cottage");
        if (!cottageEndpoints.every(hasCottagePropSlot)) continue;
        for (const endpoint of cottageEndpoints) reserveCottageProp(endpoint);
        props.push({
          id: `bunting_${midGx}_${midGz}_${span.dir}`,
          kind: "bunting",
          gx: midGx,
          gz: midGz,
          dir: span.dir,
          stance: "becoming",
          variant: "festival_pennants",
          targetGx: b2.gx,
          targetGz: b2.gz,
        });
      } else if (b1.kind === "cottage" && b2.kind === "cottage") {
        if (!hasCottagePropSlot(b1) || !hasCottagePropSlot(b2)) continue;
        reserveCottageProp(b1);
        reserveCottageProp(b2);
        props.push({
          id: `laundry_${midGx}_${midGz}_${span.dir}`,
          kind: "laundry_line",
          gx: midGx,
          gz: midGz,
          dir: span.dir,
          stance: "balanced",
          variant: "linen_wash",
          targetGx: b2.gx,
          targetGz: b2.gz,
        });
      }
    }
  }

  // 3b. Dock Goods next to water tiles adjacent to a path or building
  const dockPlacedKeys = new Set<string>();
  for (let gz = 0; gz < height; gz++) {
    for (let gx = 0; gx < width; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain !== "water" || tile.hasPath) continue;

      for (const { dir, dx, dz } of CARDINAL_DIRS) {
        const lx = gx + dx;
        const lz = gz + dz;
        if (!isInVillageBounds(lx, lz, width, height)) continue;
        const landKey = tileKey(lx, lz);
        if (dockPlacedKeys.has(landKey)) continue;

        const landTile = getTileAt(world, lx, lz);
        if (landTile.terrain === "water" || landTile.hasWall) continue;
        const landBuilding = buildingByKey.get(landKey);
        if (!landTile.hasPath && !landBuilding) continue;

        dockPlacedKeys.add(landKey);
        // Face from land tile toward water tile (opposite of dir)
        const faceWaterDir = ((dir + 2) % 4) as 0 | 1 | 2 | 3;
        const stance = evaluateLocalStance(
          world,
          buildingByKey,
          [{ gx: lx, gz: lz }],
          width,
          height
        );
        props.push({
          id: `dock_${lx}_${lz}`,
          kind: "dock_goods",
          gx: lx,
          gz: lz,
          dir: faceWaterDir,
          stance,
          variant: "crates_and_rope",
          targetGx: gx,
          targetGz: gz,
        });
      }
    }
  }

  // 3c. Doorstep Dressing on cottage/market doorsteps with clear path
  for (const building of buildings) {
    if (building.kind !== "cottage" && building.kind !== "market") continue;
    const step = CARDINAL_DIRS[building.rotation];
    if (!step) continue;

    const doorGx = building.gx + step.dx;
    const doorGz = building.gz + step.dz;
    if (!isInVillageBounds(doorGx, doorGz, width, height)) continue;

    const doorKey = tileKey(doorGx, doorGz);
    if (buildingByKey.has(doorKey)) continue;
    const doorTile = getTileAt(world, doorGx, doorGz);
    if (!doorTile.hasPath || doorTile.hasWall || doorTile.terrain === "water") {
      continue;
    }

    if (!hasCottagePropSlot(building)) continue;
    reserveCottageProp(building);

    const stance = evaluateLocalStance(
      world,
      buildingByKey,
      [{ gx: doorGx, gz: doorGz }],
      width,
      height
    );
    const isLanternKeeper = cottageRoles[building.id] === "lantern_keeper";
    const roll = hashSeed(`${world.seed}:${building.id}:doorstep`);
    const kind: UrbanPropKind =
      isLanternKeeper || roll % 2 === 1 ? "lantern_post" : "flower_box";

    props.push({
      id: `doorstep_${building.id}_${kind}`,
      kind,
      gx: doorGx,
      gz: doorGz,
      dir: building.rotation,
      stance,
      variant:
        kind === "lantern_post"
          ? world.timeOfDay === "dusk"
            ? "lit_brass_lantern"
            : "brass_lantern"
          : "terracotta_windowbox",
    });
  }

  return {
    cottageRoles,
    pocketParks,
    props,
  };
}
