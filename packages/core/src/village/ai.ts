import {
  VILLAGE_COLORS,
  VILLAGE_GRID_SIZE,
  VILLAGE_PRESETS,
  VillageCommandSchema,
  getBuildingAt,
  getTileAt,
  tileKey,
  type GridCoord,
  type VillageBuildingKind,
  type VillageColorId,
  type VillageCommand,
  type VillagePresetId,
  type VillageTile,
  type VillageWorld,
} from "./schema";

export interface VillageArchitectResult {
  reply: string;
  commands: VillageCommand[];
}

const CARDINALS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const HAMLET_COLORS: VillageColorId[] = ["terracotta", "sage", "ochre"];

const replySentence = (text: string): string => {
  const cleaned = text.replace(/\s+/g, " ").trim().replace(/[.!\s]+$/, "");
  return `${cleaned}.`;
};

const inBounds = (world: VillageWorld, gx: number, gz: number): boolean =>
  gx >= 0 &&
  gz >= 0 &&
  gx < world.width &&
  gz < world.height &&
  gx < VILLAGE_GRID_SIZE &&
  gz < VILLAGE_GRID_SIZE;

const tileAt = (world: VillageWorld, gx: number, gz: number): VillageTile | null =>
  inBounds(world, gx, gz) ? getTileAt(world, gx, gz) : null;

const isLand = (world: VillageWorld, gx: number, gz: number): boolean => {
  const tile = tileAt(world, gx, gz);
  return tile !== null && tile.terrain !== "water";
};

const isWater = (world: VillageWorld, gx: number, gz: number): boolean => {
  const tile = tileAt(world, gx, gz);
  return tile !== null && tile.terrain === "water";
};

const hasBuilding = (world: VillageWorld, gx: number, gz: number): boolean =>
  getBuildingAt(world, gx, gz) !== undefined;

const dedupeCells = (world: VillageWorld, cells: GridCoord[]): GridCoord[] => {
  const seen = new Set<string>();
  const out: GridCoord[] = [];
  for (const cell of cells) {
    if (!inBounds(world, cell.gx, cell.gz)) continue;
    const key = tileKey(cell.gx, cell.gz);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ gx: cell.gx, gz: cell.gz });
  }
  return out;
};

const manhattan = (a: GridCoord, b: GridCoord): number =>
  Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz);

const chebyshev = (a: GridCoord, b: GridCoord): number =>
  Math.max(Math.abs(a.gx - b.gx), Math.abs(a.gz - b.gz));

const forEachCell = (
  world: VillageWorld,
  visit: (gx: number, gz: number, tile: VillageTile) => void
) => {
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (!inBounds(world, gx, gz)) continue;
      visit(gx, gz, getTileAt(world, gx, gz));
    }
  }
};

const landCenter = (world: VillageWorld): GridCoord => {
  let count = 0;
  let gxSum = 0;
  let gzSum = 0;
  forEachCell(world, (gx, gz, tile) => {
    if (tile.terrain === "water") return;
    count += 1;
    gxSum += gx;
    gzSum += gz;
  });
  if (count === 0) {
    return {
      gx: Math.min(VILLAGE_GRID_SIZE - 1, Math.floor(world.width / 2)),
      gz: Math.min(VILLAGE_GRID_SIZE - 1, Math.floor(world.height / 2)),
    };
  }
  return { gx: Math.round(gxSum / count), gz: Math.round(gzSum / count) };
};

const isOpenGround = (
  world: VillageWorld,
  gx: number,
  gz: number,
  blocked: Set<string>
): boolean => {
  if (!isLand(world, gx, gz) || hasBuilding(world, gx, gz)) return false;
  if (blocked.has(tileKey(gx, gz))) return false;
  const tile = getTileAt(world, gx, gz);
  return !tile.hasPath && !tile.hasWall;
};

const isFoliagePlot = (
  world: VillageWorld,
  gx: number,
  gz: number,
  blocked: Set<string>
): boolean => {
  if (!isOpenGround(world, gx, gz, blocked)) return false;
  const tile = getTileAt(world, gx, gz);
  return tile.terrain === "meadow" || tile.terrain === "hill";
};

const isCarvableMeadow = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (!inBounds(world, gx, gz) || hasBuilding(world, gx, gz)) return false;
  const tile = getTileAt(world, gx, gz);
  return (
    tile.terrain === "meadow" &&
    !tile.hasPath &&
    !tile.hasWall
  );
};

const closestCell = (
  world: VillageWorld,
  bias: GridCoord,
  accept: (gx: number, gz: number) => boolean
): GridCoord | null => {
  let best: GridCoord | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  forEachCell(world, (gx, gz) => {
    if (!accept(gx, gz)) return;
    const score = (gx - bias.gx) ** 2 + (gz - bias.gz) ** 2;
    if (score < bestScore) {
      bestScore = score;
      best = { gx, gz };
    }
  });
  return best;
};

const bresenham = (from: GridCoord, to: GridCoord): GridCoord[] => {
  const cells: GridCoord[] = [];
  let x0 = from.gx;
  let z0 = from.gz;
  const x1 = to.gx;
  const z1 = to.gz;
  const dx = Math.abs(x1 - x0);
  const dz = Math.abs(z1 - z0);
  const sx = x0 < x1 ? 1 : -1;
  const sz = z0 < z1 ? 1 : -1;
  let err = dx - dz;
  for (;;) {
    cells.push({ gx: x0, gz: z0 });
    if (x0 === x1 && z0 === z1) break;
    const doubled = 2 * err;
    if (doubled > -dz) {
      err -= dz;
      x0 += sx;
    }
    if (doubled < dx) {
      err += dx;
      z0 += sz;
    }
  }
  return cells;
};

const windingPath = (from: GridCoord, to: GridCoord): GridCoord[] => {
  const cells: GridCoord[] = [{ gx: from.gx, gz: from.gz }];
  let gx = from.gx;
  let gz = from.gz;
  let preferX = true;
  let guard = 0;
  while ((gx !== to.gx || gz !== to.gz) && guard < VILLAGE_GRID_SIZE * 4) {
    guard += 1;
    const dx = Math.sign(to.gx - gx);
    const dz = Math.sign(to.gz - gz);
    if (dx !== 0 && dz !== 0) {
      if (preferX) gx += dx;
      else gz += dz;
      preferX = !preferX;
    } else if (dx !== 0) {
      gx += dx;
    } else {
      gz += dz;
    }
    cells.push({ gx, gz });
  }
  return cells;
};

const nearestPath = (world: VillageWorld, from: GridCoord): GridCoord | null => {
  let best: GridCoord | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  forEachCell(world, (gx, gz, tile) => {
    if (!tile.hasPath) return;
    const distance = manhattan(from, { gx, gz });
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { gx, gz };
    }
  });
  return best;
};

const pathBetween = (
  world: VillageWorld,
  from: GridCoord,
  to: GridCoord,
  wind: boolean
): GridCoord[] => dedupeCells(world, wind ? windingPath(from, to) : bresenham(from, to));

const blockedBuildings = (world: VillageWorld): Set<string> => {
  const blocked = new Set<string>();
  for (const building of Object.values(world.buildings)) {
    blocked.add(tileKey(building.gx, building.gz));
  }
  return blocked;
};

const collectSpots = (
  world: VillageWorld,
  count: number,
  spacing: number,
  blocked: Set<string>
): GridCoord[] => {
  const spots: GridCoord[] = [];
  const taken = new Set(blocked);
  const consider = (gx: number, gz: number) => {
    if (spots.length >= count) return;
    if (!isOpenGround(world, gx, gz, taken)) return;
    const tile = getTileAt(world, gx, gz);
    if (tile.terrain !== "meadow" && tile.terrain !== "hill") return;
    const spot = { gx, gz };
    for (const other of spots) {
      if (chebyshev(spot, other) < spacing) return;
    }
    for (const building of Object.values(world.buildings)) {
      if (chebyshev(spot, building) < spacing) return;
    }
    spots.push(spot);
    taken.add(tileKey(gx, gz));
  };

  forEachCell(world, (gx, gz, tile) => {
    if (tile.terrain === "meadow") consider(gx, gz);
  });
  forEachCell(world, (gx, gz, tile) => {
    if (tile.terrain === "hill") consider(gx, gz);
  });
  return spots;
};

const placeSpots = (world: VillageWorld, count: number): GridCoord[] => {
  const blocked = blockedBuildings(world);
  for (const spacing of [3, 2, 1]) {
    const spots = collectSpots(world, count, spacing, blocked);
    if (spots.length >= Math.min(count, 2) || (count === 1 && spots.length === 1)) {
      return spots;
    }
  }
  return collectSpots(world, count, 1, blocked);
};

const growCluster = (
  world: VillageWorld,
  anchor: GridCoord,
  target: number,
  blocked: Set<string>,
  lumpy: boolean
): GridCoord[] => {
  const cluster: GridCoord[] = [anchor];
  const seen = new Set<string>([tileKey(anchor.gx, anchor.gz)]);
  const queue: GridCoord[] = [anchor];
  let head = 0;
  while (head < queue.length && cluster.length < target) {
    const current = queue[head];
    head += 1;
    if (!current) break;
    for (const [dx, dz] of NEIGHBORS) {
      const gx = current.gx + dx;
      const gz = current.gz + dz;
      const key = tileKey(gx, gz);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!isFoliagePlot(world, gx, gz, blocked)) continue;
      const skipForShape = lumpy && cluster.length > 2 && (gx + gz * 2) % 5 === 0;
      if (skipForShape) continue;
      const next = { gx, gz };
      cluster.push(next);
      queue.push(next);
      if (cluster.length >= target) break;
    }
  }
  return cluster;
};

const organicCluster = (
  world: VillageWorld,
  target: number,
  blocked: Set<string>,
  bias: GridCoord
): GridCoord[] => {
  const anchor = closestCell(world, bias, (gx, gz) =>
    isFoliagePlot(world, gx, gz, blocked)
  );
  if (!anchor) return [];
  const lumpy = growCluster(world, anchor, target, blocked, true);
  if (lumpy.length >= Math.min(target, 4)) return lumpy;
  return growCluster(world, anchor, target, blocked, false);
};

const spanHasWater = (world: VillageWorld, cells: GridCoord[]): boolean =>
  cells.some((cell) => isWater(world, cell.gx, cell.gz));

const findStraightSpan = (world: VillageWorld): GridCoord[] | null => {
  let best: GridCoord[] | null = null;
  let bestPathed = true;

  const consider = (cells: GridCoord[]) => {
    const water = cells.filter((cell) => isWater(world, cell.gx, cell.gz));
    if (water.length === 0) return;
    const pathed = water.every((cell) => getTileAt(world, cell.gx, cell.gz).hasPath);
    if (!best) {
      best = cells;
      bestPathed = pathed;
      return;
    }
    if (pathed !== bestPathed) {
      if (!pathed) {
        best = cells;
        bestPathed = false;
      }
      return;
    }
    if (cells.length < best.length) {
      best = cells;
      bestPathed = pathed;
    }
  };

  const walk = (gx: number, gz: number, dx: number, dz: number) => {
    if (!isLand(world, gx, gz)) return;
    const nextX = gx + dx;
    const nextZ = gz + dz;
    if (!isWater(world, nextX, nextZ)) return;
    const cells: GridCoord[] = [{ gx, gz }];
    let x = nextX;
    let z = nextZ;
    let water = 0;
    while (isWater(world, x, z) && water <= 12) {
      cells.push({ gx: x, gz: z });
      water += 1;
      x += dx;
      z += dz;
    }
    if (water === 0 || !isLand(world, x, z)) return;
    cells.push({ gx: x, gz: z });
    consider(cells);
  };

  forEachCell(world, (gx, gz) => {
    walk(gx, gz, 1, 0);
    walk(gx, gz, 0, 1);
  });
  return best;
};

const findBuildingLink = (world: VillageWorld): GridCoord[] | null => {
  const buildings = Object.values(world.buildings);
  let best: GridCoord[] | null = null;
  for (let i = 0; i < buildings.length; i += 1) {
    for (let j = i + 1; j < buildings.length; j += 1) {
      const from = buildings[i];
      const to = buildings[j];
      if (!from || !to) continue;
      const cells = bresenham(from, to);
      if (!spanHasWater(world, cells)) continue;
      if (!best || cells.length < best.length) best = cells;
    }
  }
  return best;
};

const findPier = (world: VillageWorld): GridCoord[] | null => {
  let found: GridCoord[] | null = null;
  forEachCell(world, (gx, gz) => {
    if (found || !isLand(world, gx, gz)) return;
    for (const [dx, dz] of CARDINALS) {
      const cells: GridCoord[] = [{ gx, gz }];
      let x = gx + dx;
      let z = gz + dz;
      while (cells.length < 4 && isWater(world, x, z)) {
        cells.push({ gx: x, gz: z });
        x += dx;
        z += dz;
      }
      if (cells.length > 1) {
        found = cells;
        return;
      }
    }
  });
  return found;
};

const findOpenSquare = (world: VillageWorld): GridCoord | null => {
  const fits = (gx: number, gz: number, strictMeadow: boolean): boolean => {
    for (let dz = 0; dz < 3; dz += 1) {
      for (let dx = 0; dx < 3; dx += 1) {
        const x = gx + dx;
        const z = gz + dz;
        if (!isLand(world, x, z) || hasBuilding(world, x, z)) return false;
        const tile = getTileAt(world, x, z);
        if (strictMeadow) {
          if (tile.terrain !== "meadow" || tile.hasPath || tile.hasWall) return false;
        }
      }
    }
    return true;
  };

  for (const strictMeadow of [true, false]) {
    for (let gz = 0; gz < world.height - 2; gz += 1) {
      for (let gx = 0; gx < world.width - 2; gx += 1) {
        if (fits(gx, gz, strictMeadow)) return { gx: gx + 1, gz: gz + 1 };
      }
    }
  }
  return null;
};

const ringAround = (center: GridCoord): GridCoord[] => {
  const cells: GridCoord[] = [];
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      cells.push({ gx: center.gx + dx, gz: center.gz + dz });
    }
  }
  return cells;
};

const scoreScenic = (
  world: VillageWorld,
  gx: number,
  gz: number,
  headland: boolean
): number | null => {
  if (!isLand(world, gx, gz) || hasBuilding(world, gx, gz)) return null;
  const tile = getTileAt(world, gx, gz);
  if (tile.hasWall) return null;
  let waterNeighbors = 0;
  for (const [dx, dz] of CARDINALS) {
    if (isWater(world, gx + dx, gz + dz)) waterNeighbors += 1;
  }
  if (headland) {
    return waterNeighbors * 8 + tile.elevation * 3 + (tile.terrain === "hill" ? 2 : 0);
  }
  return tile.elevation * 8 + (tile.terrain === "hill" ? 6 : 0) + waterNeighbors;
};

const findScenic = (world: VillageWorld, headland: boolean): GridCoord | null => {
  let best: GridCoord | null = null;
  let bestScore = -1;
  forEachCell(world, (gx, gz) => {
    const score = scoreScenic(world, gx, gz, headland);
    if (score === null || score < bestScore) return;
    if (score === bestScore && best) return;
    bestScore = score;
    best = { gx, gz };
  });
  return best;
};

const terraceAt = (
  world: VillageWorld,
  size: number
): { gx: number; gz: number } | null => {
  const radius = (size - 1) / 2;
  const fits = (gx: number, gz: number): boolean => {
    for (let dz = 0; dz < size; dz += 1) {
      for (let dx = 0; dx < size; dx += 1) {
        const x = gx + dx;
        const z = gz + dz;
        if (!isLand(world, x, z) || hasBuilding(world, x, z)) return false;
        const tile = getTileAt(world, x, z);
        if (tile.hasPath || tile.hasWall) return false;
      }
    }
    return true;
  };
  for (let gz = 0; gz <= world.height - size; gz += 1) {
    for (let gx = 0; gx <= world.width - size; gx += 1) {
      if (fits(gx, gz)) return { gx: gx + radius, gz: gz + radius };
    }
  }
  return null;
};

const paintTerrain = (
  cells: GridCoord[],
  terrain: "water" | "meadow" | "hill",
  elevation: 0 | 1 | 2 | 3
): VillageCommand => ({
  type: "paint_terrain",
  cells,
  terrain,
  elevation,
});

const placeBuilding = (
  spot: GridCoord,
  kind: VillageBuildingKind,
  color: VillageColorId,
  floors: 1 | 2 | 3,
  roofStyle: "gable" | "hip" | "cone",
  id: string
): VillageCommand => ({
  type: "place_building",
  id,
  gx: spot.gx,
  gz: spot.gz,
  kind,
  color,
  floors,
  roofStyle,
});

const connectionsFor = (world: VillageWorld, spots: GridCoord[]): GridCoord[] => {
  const pieces: GridCoord[] = [];
  const existingPath = spots.some((spot) => nearestPath(world, spot));
  if (existingPath) {
    for (const spot of spots) {
      const lane = nearestPath(world, spot);
      if (!lane) continue;
      pieces.push(...pathBetween(world, lane, spot, false));
    }
    return dedupeCells(world, pieces);
  }
  for (let i = 1; i < spots.length; i += 1) {
    const prev = spots[i - 1];
    const current = spots[i];
    if (!prev || !current) continue;
    pieces.push(...pathBetween(world, prev, current, true));
  }
  return dedupeCells(world, pieces);
};

const countLabel = (count: number, singular: string, plural: string): string => {
  if (count === 1) return `A ${singular}`;
  if (count === 2) return `Two ${plural}`;
  return `Three ${plural}`;
};

const buildBridge = (world: VillageWorld): VillageArchitectResult | null => {
  const span = findStraightSpan(world) ?? findBuildingLink(world) ?? findPier(world);
  if (!span || span.length === 0) {
    const buildings = Object.values(world.buildings);
    const first = buildings[0];
    const second = buildings[1];
    if (!first || !second) return null;
    const cells = dedupeCells(world, bresenham(first, second));
    if (cells.length === 0) return null;
    return {
      reply: replySentence("A fresh path now links the two sides of the village"),
      commands: [{ type: "draw_path", cells }],
    };
  }
  const acrossWater = spanHasWater(world, span);
  return {
    reply: replySentence(
      acrossWater
        ? "A stone bridge now spans the water and links the two banks"
        : "A fresh path now links the two sides of the village"
    ),
    commands: [{ type: "draw_path", cells: dedupeCells(world, span) }],
  };
};

const buildMarket = (world: VillageWorld): VillageArchitectResult | null => {
  const center = findOpenSquare(world);
  if (!center) return null;
  const ring = ringAround(center).filter((cell) => inBounds(world, cell.gx, cell.gz));
  if (ring.length === 0) return null;
  const lane = nearestPath(world, center);
  let entrance = ring[0]!;
  if (lane) {
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const cell of ring) {
      const distance = manhattan(cell, lane);
      if (distance < bestDistance) {
        bestDistance = distance;
        entrance = cell;
      }
    }
  } else {
    entrance = ring.find((cell) => cell.gx === center.gx && cell.gz === center.gz + 1) ?? entrance;
  }
  const outward = {
    gx: entrance.gx + Math.sign(entrance.gx - center.gx),
    gz: entrance.gz + Math.sign(entrance.gz - center.gz),
  };
  const pathCells = dedupeCells(world, [entrance, outward]);
  const commands: VillageCommand[] = [
    placeBuilding(center, "market", "ochre", 1, "hip", `market_${center.gx}_${center.gz}`),
    { type: "draw_wall", cells: ring },
  ];
  if (pathCells.length > 0) commands.push({ type: "draw_path", cells: pathCells });
  return {
    reply: replySentence(
      "A walled market square opened on the meadow, with a stone archway for a gate"
    ),
    commands,
  };
};

const buildLandmark = (
  world: VillageWorld,
  kind: "mill" | "tower",
  headland: boolean,
  color: VillageColorId,
  floors: 2 | 3,
  reply: string
): VillageArchitectResult | null => {
  const spot = findScenic(world, headland) ?? findScenic(world, !headland);
  if (!spot) return null;
  const commands: VillageCommand[] = [
    placeBuilding(spot, kind, color, floors, "cone", `${kind}_${spot.gx}_${spot.gz}`),
  ];
  const lane = nearestPath(world, spot);
  const approach = lane ?? closestCell(world, spot, (gx, gz) => isLand(world, gx, gz) && (gx !== spot.gx || gz !== spot.gz));
  if (approach) {
    const cells = pathBetween(world, approach, spot, true);
    if (cells.length > 0) commands.push({ type: "draw_path", cells });
  }
  return { reply: replySentence(reply), commands };
};

const buildFoliage = (
  world: VillageWorld,
  trees: boolean,
  flowers: boolean
): VillageArchitectResult | null => {
  const blocked = blockedBuildings(world);
  const commands: VillageCommand[] = [];
  const bias = landCenter(world);
  if (trees) {
    const cells = organicCluster(world, 8, blocked, bias);
    for (const cell of cells) blocked.add(tileKey(cell.gx, cell.gz));
    if (cells.length > 0) {
      commands.push({ type: "paint_foliage", cells, foliage: "trees" });
    }
  }
  if (flowers) {
    const cells = organicCluster(world, 7, blocked, bias);
    if (cells.length > 0) {
      commands.push({ type: "paint_foliage", cells, foliage: "flowers" });
    }
  }
  if (commands.length === 0) return null;
  const reply = trees && flowers
    ? "Trees and wildflowers settled together on the open meadow"
    : flowers
      ? "Wildflowers spilled across the meadow in a small garden"
      : "A small grove of trees took root on the open meadow";
  return { reply: replySentence(reply), commands };
};

const fittingShape = (
  world: VillageWorld,
  shape: ReadonlyArray<readonly [number, number]>
): GridCoord[] | null => {
  const bias = landCenter(world);
  let best: GridCoord[] | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  forEachCell(world, (gx, gz) => {
    const cells = shape.map(([dx, dz]) => ({ gx: gx + dx, gz: gz + dz }));
    if (!cells.every((cell) => isCarvableMeadow(world, cell.gx, cell.gz))) return;
    const score = (gx - bias.gx) ** 2 + (gz - bias.gz) ** 2;
    if (score < bestScore) {
      bestScore = score;
      best = cells;
    }
  });
  return best;
};

const carveMeander = (world: VillageWorld, length: number): GridCoord[] => {
  const start = closestCell(world, landCenter(world), (gx, gz) =>
    isCarvableMeadow(world, gx, gz)
  );
  if (!start) return [];
  const cells: GridCoord[] = [start];
  const used = new Set<string>([tileKey(start.gx, start.gz)]);
  let gx = start.gx;
  let gz = start.gz;
  const steps: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [1, 0],
    [0, 1],
    [1, 0],
    [0, 1],
    [0, 1],
    [-1, 0],
    [0, 1],
    [1, 0],
    [0, -1],
    [1, 0],
    [0, 1],
  ];
  for (const [dx, dz] of steps) {
    if (cells.length >= length) break;
    const options: Array<readonly [number, number]> = [
      [dx, dz],
      [dz, dx],
      [dx, 0],
      [0, dz],
    ];
    let stepped = false;
    for (const [sx, sz] of options) {
      if (sx === 0 && sz === 0) continue;
      const nx = gx + sx;
      const nz = gz + sz;
      const key = tileKey(nx, nz);
      if (used.has(key) || !isCarvableMeadow(world, nx, nz)) continue;
      used.add(key);
      cells.push({ gx: nx, gz: nz });
      gx = nx;
      gz = nz;
      stepped = true;
      break;
    }
    if (!stepped) continue;
  }
  return cells.length >= 4 ? cells : [];
};

const buildWater = (world: VillageWorld, kind: "river" | "pond" | "moat"): VillageArchitectResult | null => {
  if (kind === "moat") {
    const building = Object.values(world.buildings)[0];
    if (building) {
      const cells = ringAround(building).filter((cell) =>
        isCarvableMeadow(world, cell.gx, cell.gz)
      );
      if (cells.length >= 3) {
        return {
          reply: replySentence("A quiet moat now curls around the village"),
          commands: [paintTerrain(cells, "water", 0)],
        };
      }
    }
  }
  const pond = fittingShape(world, [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
  ]) ?? fittingShape(world, [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [1, 2],
  ]);
  const creek = carveMeander(world, kind === "pond" ? 6 : 10);
  const cells = kind === "pond" ? pond ?? creek : creek.length > 0 ? creek : pond;
  if (!cells || cells.length === 0) return null;
  return {
    reply: replySentence(
      kind === "pond"
        ? "A small pond settled into the meadow"
        : "A meandering creek now winds through the meadow"
    ),
    commands: [paintTerrain(dedupeCells(world, cells), "water", 0)],
  };
};

const buildHill = (world: VillageWorld): VillageArchitectResult | null => {
  const center = terraceAt(world, 5) ?? terraceAt(world, 3);
  if (!center) return null;
  const bands = new Map<1 | 2 | 3, GridCoord[]>();
  const reach = terraceAt(world, 5) ? 2 : 1;
  for (let dz = -reach; dz <= reach; dz += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const gx = center.gx + dx;
      const gz = center.gz + dz;
      if (!inBounds(world, gx, gz) || hasBuilding(world, gx, gz)) continue;
      const distance = Math.max(Math.abs(dx), Math.abs(dz));
      const elevation = (distance === 0 ? 3 : distance === 1 && reach === 2 ? 2 : 1) as 1 | 2 | 3;
      const band = bands.get(elevation) ?? [];
      band.push({ gx, gz });
      bands.set(elevation, band);
    }
  }
  const commands: VillageCommand[] = [];
  for (const elevation of [1, 2, 3] as const) {
    const cells = bands.get(elevation);
    if (!cells || cells.length === 0) continue;
    commands.push(paintTerrain(cells, "hill", elevation));
  }
  if (commands.length === 0) return null;
  return {
    reply: replySentence("A soft terraced hill rose from the meadow"),
    commands,
  };
};

const buildHamlet = (world: VillageWorld, count: number): VillageArchitectResult | null => {
  const spots = placeSpots(world, count);
  if (spots.length === 0) return null;
  const commands: VillageCommand[] = spots.map((spot, index) =>
    placeBuilding(
      spot,
      "cottage",
      HAMLET_COLORS[index % HAMLET_COLORS.length] ?? "terracotta",
      1,
      "gable",
      `cottage_${spot.gx}_${spot.gz}`
    )
  );
  const path = connectionsFor(world, spots);
  if (path.length > 0) commands.push({ type: "draw_path", cells: path });
  const noun = countLabel(spots.length, "cozy cottage", "cozy cottages");
  return {
    reply: replySentence(`${noun} settled on the meadow and joined the nearest lane`),
    commands,
  };
};

const buildFallback = (world: VillageWorld): VillageArchitectResult => {
  const spots = placeSpots(world, 1);
  const commands: VillageCommand[] = [];
  const blocked = blockedBuildings(world);
  let cottage = spots[0] ?? null;
  if (!cottage) {
    const gx = Math.min(world.width - 1, 9);
    const gz = Math.min(world.height - 1, 9);
    const pad = dedupeCells(world, [
      { gx, gz },
      { gx: gx + 1, gz },
      { gx, gz: gz + 1 },
      { gx: gx + 1, gz: gz + 1 },
    ]);
    if (pad.length > 0) {
      commands.push(paintTerrain(pad, "meadow", 1));
      cottage = pad[0] ?? null;
    }
  }
  if (cottage) {
    blocked.add(tileKey(cottage.gx, cottage.gz));
    commands.push(placeBuilding(cottage, "cottage", "terracotta", 1, "gable", `cottage_${cottage.gx}_${cottage.gz}`));
  }
  const flowerBias = cottage ?? landCenter(world);
  const flowers = organicCluster(world, 5, blocked, flowerBias);
  for (const cell of flowers) blocked.add(tileKey(cell.gx, cell.gz));
  if (flowers.length > 0) {
    commands.push({ type: "paint_foliage", cells: flowers, foliage: "flowers" });
  }
  const treeBias = {
    gx: Math.min(world.width - 1, flowerBias.gx + 6),
    gz: Math.min(world.height - 1, flowerBias.gz + 3),
  };
  const trees = organicCluster(world, 4, blocked, treeBias);
  if (trees.length > 0) {
    commands.push({ type: "paint_foliage", cells: trees, foliage: "trees" });
  }
  if (cottage) {
    const lane = nearestPath(world, cottage);
    const garden = flowers[0];
    const target = lane ?? garden;
    if (target) {
      const path = pathBetween(world, target, cottage, false);
      if (path.length > 0) commands.push({ type: "draw_path", cells: path });
    }
  }
  return {
    reply: replySentence(
      "A cottage, a flower garden, a connecting path, and a few trees made the island cozier"
    ),
    commands,
  };
};

const presetFromPrompt = (text: string): VillagePresetId | null => {
  if (/\bwillow[\s_-]*bend\b/.test(text)) return "willow_bend";
  if (/\btwin[\s_-]*rivers?\b/.test(text)) return "twin_rivers";
  if (/\b(keep|castle)\b/.test(text)) return "hilltop_keep";
  if (/\bharbou?r\b/.test(text)) return "harbor_cove";
  if (/\bmeadow[\s_-]*island\b/.test(text) || /\bmeadow_island\b/.test(text)) {
    return "meadow_island";
  }
  if (/\bpreset\b/.test(text) && /\bmeadow\b/.test(text)) return "meadow_island";
  return null;
};

const presetReply = (preset: VillagePresetId): string => {
  if (preset === "harbor_cove") {
    return "The harbor cove rolled in, with its bay, quay, and lighthouse ready for boats";
  }
  if (preset === "twin_rivers") {
    return "Twin rivers now braid around a little market island";
  }
  if (preset === "hilltop_keep") {
    return "A hilltop keep rose above the valley, gate and watchtower in place";
  }
  return "The meadow island returned, green and gentle and ready for play";
};

const detectTime = (text: string): "day" | "dusk" | null => {
  if (/\b(dusk|night|sunset|evening)\b/.test(text)) return "dusk";
  if (/\b(morning|dawn|daytime|noon)\b/.test(text) || /\bday\b/.test(text)) return "day";
  return null;
};

const timeReply = (text: string, time: "day" | "dusk"): string => {
  if (time === "day") return "Morning light spills back over the island.";
  if (/\bnight\b/.test(text)) return "Night settles in as a long cozy dusk.";
  if (/\bsunset\b/.test(text)) return "Sunset washes the island in a soft dusk.";
  return "The village eases into a warm dusk.";
};

const SPECIFIC_INTENT =
  /\b(bridges?|connect|plazas?|markets?|squares?|walled|cottages?|houses?|hamlets?|neighborhoods?|villages?|windmills?|mills?|towers?|lighthouses?|forests?|trees?|woods?|woodlands?|flowers?|gardens?|rivers?|creeks?|ponds?|lakes?|moats?|water|mountains?|hills?|terraces?|harbou?r|keep|castle|preset|meadow)\b/;

const attachTime = (
  result: VillageArchitectResult,
  time: VillageCommand | null
): VillageArchitectResult => {
  if (!time || result.commands.some((command) => command.type === "set_time_of_day")) {
    return result;
  }
  return { reply: result.reply, commands: [...result.commands, time] };
};

const planStructure = (text: string, world: VillageWorld): VillageArchitectResult | null => {
  if (
    /\bbridges?\b/.test(text) ||
    (/\bconnect\b/.test(text) && !/\b(cottages?|houses?|hamlets?|neighborhoods?)\b/.test(text))
  ) {
    return buildBridge(world);
  }
  if (
    /\b(plazas?|markets?|squares?)\b/.test(text) ||
    (/\bwalled\b/.test(text) && !/\b(gardens?|flowers?)\b/.test(text))
  ) {
    return buildMarket(world);
  }
  if (/\blighthouses?\b/.test(text)) {
    return buildLandmark(
      world,
      "tower",
      true,
      "harbor",
      3,
      "A lighthouse tower now stands on the headland, with a path winding up to it"
    );
  }
  if (/\btowers?\b/.test(text)) {
    return buildLandmark(
      world,
      "tower",
      true,
      "terracotta",
      3,
      "A tower now stands on the scenic ground, with a path winding up to it"
    );
  }
  if (/\b(windmills?|mills?)\b/.test(text)) {
    return buildLandmark(
      world,
      "mill",
      false,
      "ochre",
      2,
      "A windmill took the high ground, with a winding path up to its door"
    );
  }
  const trees = /\b(forests?|trees?|woods?|woodlands?)\b/.test(text);
  const flowers = /\b(flowers?|gardens?)\b/.test(text);
  if (trees || flowers) return buildFoliage(world, trees, flowers);
  if (/\b(cottages?|houses?|hamlets?|neighborhoods?|villages?)\b/.test(text)) {
    return buildHamlet(world, 3);
  }
  return null;
};

const planPrompt = (text: string, world: VillageWorld): VillageArchitectResult | null => {
  if (/\b(cozier|cosier|surprise|spruce)\b/.test(text) && !SPECIFIC_INTENT.test(text)) {
    return buildFallback(world);
  }
  const structure = planStructure(text, world);
  if (structure) return structure;
  const preset = presetFromPrompt(text);
  if (preset) {
    return {
      reply: replySentence(presetReply(preset)),
      commands: [{ type: "load_preset", preset }],
    };
  }
  if (/\bmoats?\b/.test(text)) return buildWater(world, "moat");
  if (/\b(rivers?|creeks?)\b/.test(text)) return buildWater(world, "river");
  if (/\b(ponds?|lakes?|water)\b/.test(text)) return buildWater(world, "pond");
  if (/\b(mountains?|hills?|terraces?)\b/.test(text)) return buildHill(world);
  return null;
};

const finalize = (result: VillageArchitectResult): VillageArchitectResult => {
  const commands: VillageCommand[] = [];
  for (const command of result.commands) {
    const parsed = VillageCommandSchema.safeParse(command);
    if (parsed.success) commands.push(parsed.data);
  }
  return { reply: replySentence(result.reply), commands };
};

const commandExamples = (): VillageCommand[] => [
  {
    type: "paint_terrain",
    cells: [{ gx: 4, gz: 4 }],
    terrain: "meadow",
    elevation: 1,
  },
  {
    type: "draw_path",
    cells: [
      { gx: 4, gz: 4 },
      { gx: 5, gz: 4 },
    ],
  },
  {
    type: "draw_wall",
    cells: [
      { gx: 4, gz: 5 },
      { gx: 5, gz: 5 },
    ],
  },
  {
    type: "place_building",
    gx: 6,
    gz: 6,
    kind: "cottage",
    color: "terracotta",
    floors: 1,
    roofStyle: "gable",
  },
  {
    type: "paint_foliage",
    cells: [
      { gx: 7, gz: 6 },
      { gx: 8, gz: 6 },
    ],
    foliage: "trees",
  },
  { type: "set_time_of_day", timeOfDay: "dusk" },
  { type: "load_preset", preset: "harbor_cove" },
];

/** Compact island summary an in-app or remote architect can plan against. */
export const describeVillageForLLM = (world: VillageWorld): Record<string, unknown> => {
  let waterCellsCount = 0;
  let pathCount = 0;
  let wallCount = 0;
  let landCount = 0;
  let minGx = Number.POSITIVE_INFINITY;
  let minGz = Number.POSITIVE_INFINITY;
  let maxGx = Number.NEGATIVE_INFINITY;
  let maxGz = Number.NEGATIVE_INFINITY;

  forEachCell(world, (gx, gz, tile) => {
    if (tile.terrain === "water") waterCellsCount += 1;
    else {
      landCount += 1;
      minGx = Math.min(minGx, gx);
      minGz = Math.min(minGz, gz);
      maxGx = Math.max(maxGx, gx);
      maxGz = Math.max(maxGz, gz);
    }
    if (tile.hasPath) pathCount += 1;
    if (tile.hasWall) wallCount += 1;
  });

  const buildings = Object.values(world.buildings)
    .map((building) => ({
      id: building.id,
      kind: building.kind,
      color: building.color,
      gx: building.gx,
      gz: building.gz,
      floors: building.floors,
    }))
    .sort((a, b) => a.id.localeCompare(b.id) || a.gx - b.gx || a.gz - b.gz);

  return {
    mode: world.mode,
    timeOfDay: world.timeOfDay,
    width: world.width,
    height: world.height,
    landBounds:
      landCount > 0 ? { minGx, minGz, maxGx, maxGz } : null,
    waterCellsCount,
    buildings,
    pathCount,
    wallCount,
    presets: [...VILLAGE_PRESETS],
    colors: [...VILLAGE_COLORS],
    notes:
      "Omitted tiles are calm water. A path on water becomes a stone bridge. A path across a wall carves an archway gate. Foliage sticks on open meadow or hill without a path, wall, or building.",
    commandExamples: commandExamples(),
  };
};

/** Validates a command list, or `{ commands: [...] }`, against `VillageCommandSchema`. */
export const parseVillageCommandBatch = (
  raw: unknown
): { ok: true; commands: VillageCommand[] } | { ok: false; error: string } => {
  const list = Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === "object" &&
        Array.isArray((raw as { commands?: unknown }).commands)
      ? (raw as { commands: unknown[] }).commands
      : null;
  if (!list) {
    return {
      ok: false,
      error: "Expected an array of village commands or { commands: [...] }.",
    };
  }
  const commands: VillageCommand[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const parsed = VillageCommandSchema.safeParse(list[index]);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join(".") || String(index);
      return {
        ok: false,
        error: `Invalid command at index ${index} (${path}): ${issue?.message ?? "invalid"}`,
      };
    }
    commands.push(parsed.data);
  }
  return { ok: true, commands };
};

/**
 * Deterministic local architect. Inspects the live island and returns a short
 * reply plus commands for bridges, hamlets, markets, groves, water, hills,
 * time of day, and presets.
 */
export const interpretVillagePrompt = (
  prompt: string,
  world: VillageWorld
): VillageArchitectResult => {
  const text = prompt.toLowerCase();
  const timeOfDay = detectTime(text);
  const timeCommand: VillageCommand | null = timeOfDay
    ? { type: "set_time_of_day", timeOfDay }
    : null;
  const planned = planPrompt(text, world);
  if (planned) return finalize(attachTime(planned, timeCommand));
  if (timeCommand && timeOfDay) {
    return finalize({
      reply: timeReply(text, timeOfDay),
      commands: [timeCommand],
    });
  }
  return finalize(buildFallback(world));
};
