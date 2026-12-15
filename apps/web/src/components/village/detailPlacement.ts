import {
  buildingPose,
  getTileAt,
  gridToWorldXZ,
  type DerivedVillageFeatures,
  type KitchenGarden,
  type VillageWorld,
} from "@blocks/core";
import { seeded } from "./crossing/paint";
import type { DetailKit } from "./detailKit";
import type { VillageField } from "./villageField";

export type DetailKind = Exclude<keyof DetailKit, "dispose">;

export interface PlacedDetail {
  key: string;
  kind: DetailKind;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  /** Whether to render a subtle contact shadow beneath this prop */
  shadowRadius?: number;
  /** Whether to render an inverted-hull ink outline (skipped for tiny stones/flowers) */
  inked?: boolean;
}

export interface DetailAnchorTree {
  key: string;
  kind: "willow" | "apple";
  x: number;
  z: number;
  scale: number;
}

export interface DetailAnchorBankRock {
  key: string;
  x: number;
  z: number;
  scale: number;
  rotY: number;
}

export interface DetailAnchorSpot {
  x: number;
  z: number;
  rotY: number;
}

export interface DetailPlanInput {
  world: VillageWorld;
  field: Pick<VillageField, "sampleHeight" | "sampleWaterDistance">;
  bridges: DerivedVillageFeatures["bridges"];
  gardens: KitchenGarden[];
  trees: DetailAnchorTree[];
  bankRocks: DetailAnchorBankRock[];
  fishingSpots: DetailAnchorSpot[];
}

function hashId(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return Math.abs(h) || 1;
}

/**
 * Deterministic storytelling placement engine for the environmental detail layer.
 *
 * Places stepping stones, rustic split-rail fences, garden gates, botanicals
 * (ferns, mushrooms, wildflowers, yellow flag irises), and domestic props
 * (woodpiles, benches, wheelbarrows, watering cans, flowerpots, harvest baskets,
 * brooms/boots, garden lanterns) with meaningful spatial relationships while
 * keeping paths, doorways, water, fishing spots, and the central buildable
 * meadow uncluttered for strategic Plan readability.
 */
export function planVillageDetails(input: DetailPlanInput): PlacedDetail[] {
  const { world, field, bridges, gardens, trees, bankRocks, fishingSpots } = input;
  const out: PlacedDetail[] = [];
  const placed: Array<{ x: number; z: number; r: number }> = [];

  const [ox, oz] = gridToWorldXZ(0, 0, world.width, world.height);
  const buildings = Object.values(world.buildings);
  const buildingCenters = buildings.map((b) => {
    const [bx, bz] = gridToWorldXZ(b.gx, b.gz, world.width, world.height);
    return { id: b.id, x: bx, z: bz };
  });

  function tileAtWorld(wx: number, wz: number) {
    const gx = Math.round(wx - ox);
    const gz = Math.round(wz - oz);
    return getTileAt(world, gx, gz);
  }

  function isInsideRim(wx: number, wz: number, margin = 8.45): boolean {
    return Math.hypot(wx, wz) <= margin;
  }

  function clearsFishing(wx: number, wz: number): boolean {
    return !fishingSpots.some((spot) => {
      const dx = wx - spot.x;
      const dz = wz - spot.z;
      const along = dx * Math.sin(spot.rotY) + dz * Math.cos(spot.rotY);
      const across = dx * Math.cos(spot.rotY) - dz * Math.sin(spot.rotY);
      return along > -0.45 && along < 1.15 && Math.abs(across) < 0.42;
    });
  }

  function clearsOtherBuildings(wx: number, wz: number, ignoreId?: string, minDist = 0.72): boolean {
    return !buildingCenters.some(
      (b) => b.id !== ignoreId && Math.hypot(wx - b.x, wz - b.z) < minDist
    );
  }

  function clearsPlaced(wx: number, wz: number, radius: number): boolean {
    return !placed.some((p) => Math.hypot(wx - p.x, wz - p.z) < p.r + radius);
  }

  function tryPlace(
    item: Omit<PlacedDetail, "y">,
    opts: {
      clearance: number;
      minWater?: number;
      allowPath?: boolean;
      ignoreBuildingId?: string;
      minBuildingDist?: number;
      rimMargin?: number;
      yOffset?: number;
    }
  ): boolean {
    if (!isInsideRim(item.x, item.z, opts.rimMargin ?? 8.42)) return false;
    const minWater = opts.minWater ?? 0.22;
    if (field.sampleWaterDistance(item.x, item.z) < minWater) return false;
    const tile = tileAtWorld(item.x, item.z);
    if (tile.terrain === "water" || tile.hasWall) return false;
    if (!opts.allowPath && tile.hasPath) return false;
    if (!clearsFishing(item.x, item.z)) return false;
    if (!clearsOtherBuildings(item.x, item.z, opts.ignoreBuildingId, opts.minBuildingDist ?? 0.68)) {
      return false;
    }
    if (opts.clearance > 0 && !clearsPlaced(item.x, item.z, opts.clearance)) return false;

    const y = field.sampleHeight(item.x, item.z) + (opts.yOffset ?? 0);
    out.push({ ...item, y });
    if (opts.clearance > 0) {
      placed.push({ x: item.x, z: item.z, r: opts.clearance });
    }
    return true;
  }

  // ── 1. Cottage, Town Hall, Market & Windmill domestic storytelling ───────────
  for (const b of buildings) {
    const pose = buildingPose(b, world.width, world.height);
    const r = seeded(world.seed + hashId(b.id));
    const s = pose.scale;

    if (b.kind === "cottage" || b.kind === "town_center") {
      // Sheltered side woodpile tucked along the left wall
      const [wx, wz] = pose.project(-1.14, -0.02);
      tryPlace(
        {
          key: `prop:woodpile:${b.id}`,
          kind: "woodpile",
          x: wx,
          z: wz,
          rotY: pose.yaw + Math.PI / 2 + (r() - 0.5) * 0.14,
          scale: 0.92 * (s / 0.64),
          shadowRadius: 0.42,
          inked: true,
        },
        { clearance: 0.34, ignoreBuildingId: b.id, minWater: 0.26 }
      );

      // Terracotta pot cluster flanking the porch / front wall
      const [px, pz] = pose.project(-0.62, 0.86);
      tryPlace(
        {
          key: `prop:pots:${b.id}`,
          kind: "potCluster",
          x: px,
          z: pz,
          rotY: pose.yaw + (r() - 0.5) * 0.6,
          scale: 0.95 * (s / 0.64),
          shadowRadius: 0.2,
          inked: true,
        },
        { clearance: 0.16, ignoreBuildingId: b.id, allowPath: true, minWater: 0.16 }
      );

      // Leaning broom & muddy boots beside the doorway (or watering can on alternate cottages)
      const [bx, bz] = pose.project(0.88, 0.62);
      const doorProp: DetailKind = r() < 0.62 ? "broomAndBoots" : "wateringCan";
      tryPlace(
        {
          key: `prop:door:${b.id}`,
          kind: doorProp,
          x: bx,
          z: bz,
          rotY: pose.yaw - 0.24 + (r() - 0.5) * 0.22,
          scale: 0.82 * (s / 0.64),
          shadowRadius: 0.15,
          inked: true,
        },
        { clearance: 0.16, ignoreBuildingId: b.id, allowPath: true, minWater: 0.16 }
      );

      // Cozy garden bench or harvest basket on the sunny side
      if (b.kind === "town_center" || r() < 0.72) {
        const [sx, sz] = pose.project(-1.05, 0.92);
        const yardProp: DetailKind = b.kind === "town_center" ? "bench" : r() < 0.55 ? "bench" : "wheelbarrow";
        tryPlace(
          {
            key: `prop:yard:${b.id}`,
            kind: yardProp,
            x: sx,
            z: sz,
            rotY: pose.yaw + 0.32 + (r() - 0.5) * 0.25,
            scale: 0.88 * (s / 0.64),
            shadowRadius: 0.34,
            inked: true,
          },
          { clearance: 0.28, ignoreBuildingId: b.id, minWater: 0.26 }
        );
      }

      // Warm brass garden lantern beside Town Hall's entry lane
      if (b.kind === "town_center") {
        const [lx, lz] = pose.project(0.98, 1.24);
        tryPlace(
          {
            key: `prop:lantern:hall:${b.id}`,
            kind: "gardenLantern",
            x: lx,
            z: lz,
            rotY: pose.yaw - Math.PI * 0.75,
            scale: 0.92,
            shadowRadius: 0.18,
            inked: true,
          },
          { clearance: 0.18, ignoreBuildingId: b.id, minWater: 0.22 }
        );
      }

      // Stepping stone trail leading from the porch out into the yard/lane
      const stoneCount = b.kind === "town_center" ? 5 : 4;
      for (let i = 0; i < stoneCount; i++) {
        const u = 0.42 + (i % 2 === 0 ? -0.1 : 0.11) + (r() - 0.5) * 0.08;
        const v = 1.18 + i * 0.34;
        const [stX, stZ] = pose.project(u, v);
        tryPlace(
          {
            key: `step:${b.id}:${i}`,
            kind: i % 2 === 0 ? "steppingStoneA" : "steppingStoneB",
            x: stX,
            z: stZ,
            rotY: pose.yaw + (r() - 0.5) * 0.7,
            scale: (0.94 - i * 0.05) * (s / 0.64),
            inked: false,
          },
          {
            clearance: 0,
            ignoreBuildingId: b.id,
            allowPath: true,
            minWater: 0.18,
            yOffset: 0.004,
          }
        );
      }

      // Rustic split-rail cottage fence with wildflower base tufts on a clear meadow flank
      if (b.kind === "cottage") {
        const side = b.rotation >= 2 ? 1 : -1;
        const clear = [1, 2, 3].every((step) => {
          const gx = b.gx + side * step;
          const gz = b.gz + step + 1;
          const t = getTileAt(world, gx, gz);
          return (
            t.terrain === "meadow" &&
            !t.hasPath &&
            !t.hasWall &&
            t.foliage === "none" &&
            !buildings.some((o) => o.gx === gx && o.gz === gz)
          );
        });
        if (clear) {
          const [cx, cz] = gridToWorldXZ(b.gx, b.gz, world.width, world.height);
          const angle = Math.atan2(-(1), side); // runs along (side, +1) diagonal
          const segs = 3;
          for (let i = 0; i < segs; i++) {
            const d = 1.15 + i * 0.57;
            const fx = cx + side * d;
            const fz = cz + d + 0.92;
            const isGate = i === 1 && r() < 0.48;
            const placedFence = tryPlace(
              {
                key: `fence:${b.id}:${i}`,
                kind: isGate ? "gardenGate" : "splitFenceSection",
                x: fx,
                z: fz,
                rotY: angle + (r() - 0.5) * 0.04,
                scale: 1.0,
                shadowRadius: 0.28,
                inked: true,
              },
              { clearance: 0.2, ignoreBuildingId: b.id, minWater: 0.3 }
            );
            // Wildflowers & ferns tucked naturally along the fence posts
            if (placedFence && i !== 1) {
              tryPlace(
                {
                  key: `fence-flora:${b.id}:${i}`,
                  kind: i % 2 === 0 ? "wildflowers" : "fern",
                  x: fx + (r() - 0.5) * 0.34,
                  z: fz + 0.16 + (r() - 0.5) * 0.16,
                  rotY: r() * Math.PI * 2,
                  scale: 0.85 + r() * 0.3,
                  inked: false,
                },
                { clearance: 0.12, ignoreBuildingId: b.id, minWater: 0.2 }
              );
            }
          }
        }
      }
    } else if (b.kind === "market") {
      // Harvest baskets & wheelbarrow around the open market stall
      const [hx, hz] = pose.project(-0.96, 0.58);
      tryPlace(
        {
          key: `prop:basket:${b.id}`,
          kind: "harvestBasket",
          x: hx,
          z: hz,
          rotY: pose.yaw + 0.4,
          scale: 0.98,
          shadowRadius: 0.2,
          inked: true,
        },
        { clearance: 0.18, ignoreBuildingId: b.id, allowPath: true, minWater: 0.18 }
      );
      const [wbX, wbZ] = pose.project(1.06, -0.18);
      tryPlace(
        {
          key: `prop:barrow:${b.id}`,
          kind: "wheelbarrow",
          x: wbX,
          z: wbZ,
          rotY: pose.yaw + 0.85,
          scale: 0.92,
          shadowRadius: 0.32,
          inked: true,
        },
        { clearance: 0.26, ignoreBuildingId: b.id, minWater: 0.24 }
      );
      // Stepping stones welcoming shoppers from the lane
      for (let i = 0; i < 3; i++) {
        const [stX, stZ] = pose.project((i - 1) * 0.26, 0.98 + i * 0.16);
        tryPlace(
          {
            key: `step:market:${b.id}:${i}`,
            kind: i % 2 === 0 ? "steppingStoneA" : "steppingStoneB",
            x: stX,
            z: stZ,
            rotY: pose.yaw + (r() - 0.5) * 0.5,
            scale: 0.88,
            inked: false,
          },
          { clearance: 0, ignoreBuildingId: b.id, allowPath: true, minWater: 0.18, yOffset: 0.004 }
        );
      }
    } else if (b.kind === "mill") {
      const [bx, bz] = pose.project(0.88, 0.52);
      tryPlace(
        {
          key: `prop:mill-basket:${b.id}`,
          kind: "harvestBasket",
          x: bx,
          z: bz,
          rotY: pose.yaw - 0.3,
          scale: 0.95,
          shadowRadius: 0.2,
          inked: true,
        },
        { clearance: 0.2, ignoreBuildingId: b.id, allowPath: true, minWater: 0.2 }
      );
      const [wx, wz] = pose.project(-0.98, 0.34);
      tryPlace(
        {
          key: `prop:mill-wood:${b.id}`,
          kind: "woodpile",
          x: wx,
          z: wz,
          rotY: pose.yaw + 0.5,
          scale: 0.84,
          shadowRadius: 0.36,
          inked: true,
        },
        { clearance: 0.3, ignoreBuildingId: b.id, minWater: 0.24 }
      );
    }
  }

  // ── 2. Kitchen garden tools (watering can & harvest basket) ────────────────
  for (const plot of gardens) {
    const r = seeded(world.seed + hashId(plot.marketId) + 91);
    const cos = Math.cos(plot.yaw);
    const sin = Math.sin(plot.yaw);
    const wx = plot.x + cos * 0.62 - sin * 0.24;
    const wz = plot.z + sin * 0.62 + cos * 0.24;
    tryPlace(
      {
        key: `garden:can:${plot.marketId}`,
        kind: "wateringCan",
        x: wx,
        z: wz,
        rotY: plot.yaw + 0.7 + (r() - 0.5) * 0.4,
        scale: 0.96,
        shadowRadius: 0.16,
        inked: true,
      },
      { clearance: 0.16, minWater: 0.22 }
    );
    const bx = plot.x - cos * 0.58 + sin * 0.36;
    const bz = plot.z - sin * 0.58 - cos * 0.36;
    tryPlace(
      {
        key: `garden:basket:${plot.marketId}`,
        kind: "harvestBasket",
        x: bx,
        z: bz,
        rotY: plot.yaw - 0.5,
        scale: 0.9,
        shadowRadius: 0.18,
        inked: true,
      },
      { clearance: 0.18, minWater: 0.22 }
    );
  }

  // ── 3. Bridge approaches: lanterns, stepping stones & abutment botanicals ──
  for (const bridge of bridges) {
    const [bx, bz] = gridToWorldXZ(bridge.gx, bridge.gz, world.width, world.height);
    const r = seeded(world.seed + bridge.gx * 97 + bridge.gz * 193);
    const ew = bridge.orientation === "ew";
    const ax = ew ? 1 : 0;
    const az = ew ? 0 : 1;
    const px = -az;
    const pz = ax;

    // Two warm brass lanterns framing the bridge approaches outside the wing walls
    for (const [endSign, sideSign] of [
      [-1, 1],
      [1, -1],
    ] as const) {
      const lx = bx + ax * endSign * 1.02 + px * sideSign * 0.46;
      const lz = bz + az * endSign * 1.02 + pz * sideSign * 0.46;
      const faceYaw = Math.atan2(-px * sideSign, -pz * sideSign);
      tryPlace(
        {
          key: `bridge:lantern:${bridge.gx}:${bridge.gz}:${endSign}`,
          kind: "gardenLantern",
          x: lx,
          z: lz,
          rotY: faceYaw,
          scale: 0.88,
          shadowRadius: 0.16,
          inked: true,
        },
        { clearance: 0.2, allowPath: true, minWater: 0.22 }
      );
    }

    // Stepping stones feathering out from both bridge approaches into the lane
    for (const endSign of [-1, 1] as const) {
      for (let i = 0; i < 3; i++) {
        const dist = 0.96 + i * 0.28;
        const jitter = (i % 2 === 0 ? 1 : -1) * 0.08 + (r() - 0.5) * 0.06;
        const sx = bx + ax * endSign * dist + px * jitter;
        const sz = bz + az * endSign * dist + pz * jitter;
        tryPlace(
          {
            key: `bridge:step:${bridge.gx}:${bridge.gz}:${endSign}:${i}`,
            kind: i % 2 === 0 ? "steppingStoneA" : "steppingStoneB",
            x: sx,
            z: sz,
            rotY: (ew ? 0 : Math.PI / 2) + (r() - 0.5) * 0.6,
            scale: 0.95 - i * 0.08,
            inked: false,
          },
          { clearance: 0, allowPath: true, minWater: 0.16, yOffset: 0.005 }
        );
      }
    }

    // Lush irises & woodland ferns hugging the bridge abutments
    for (const endSign of [-1, 1] as const) {
      for (const sideSign of [-1, 1] as const) {
        const fx = bx + ax * endSign * 0.72 + px * sideSign * 0.62;
        const fz = bz + az * endSign * 0.72 + pz * sideSign * 0.62;
        tryPlace(
          {
            key: `bridge:flora:${bridge.gx}:${bridge.gz}:${endSign}:${sideSign}`,
            kind: (endSign + sideSign) === 0 ? "irisClump" : "fern",
            x: fx,
            z: fz,
            rotY: r() * Math.PI * 2,
            scale: 0.92 + r() * 0.24,
            inked: false,
          },
          { clearance: 0.16, minWater: 0.08 }
        );
      }
    }
  }

  // ── 4. Tree bases: woodland mushrooms, ferns & willow-side bench ───────────
  for (const tree of trees) {
    const r = seeded(world.seed + hashId(tree.key));
    const baseDist = tree.kind === "willow" ? 0.52 : 0.36;

    // Woodland mushroom cluster at the tree roots
    const a1 = r() * Math.PI * 2;
    tryPlace(
      {
        key: `tree:mush:${tree.key}`,
        kind: "mushrooms",
        x: tree.x + Math.cos(a1) * baseDist,
        z: tree.z + Math.sin(a1) * baseDist,
        rotY: r() * Math.PI * 2,
        scale: (tree.kind === "willow" ? 1.08 : 0.85) + r() * 0.2,
        inked: false,
      },
      { clearance: 0.14, minWater: 0.2 }
    );

    // Arching woodland fern opposite the mushrooms
    const a2 = a1 + Math.PI * (0.72 + r() * 0.55);
    tryPlace(
      {
        key: `tree:fern:${tree.key}`,
        kind: "fern",
        x: tree.x + Math.cos(a2) * (baseDist + 0.08),
        z: tree.z + Math.sin(a2) * (baseDist + 0.08),
        rotY: r() * Math.PI * 2,
        scale: (tree.kind === "willow" ? 1.1 : 0.82) + r() * 0.22,
        inked: false,
      },
      { clearance: 0.16, minWater: 0.18 }
    );

    // Extra wildflowers and a cozy resting bench near the great weeping willow
    if (tree.kind === "willow") {
      const a3 = a1 + Math.PI * 0.42;
      tryPlace(
        {
          key: `tree:wild:${tree.key}`,
          kind: "wildflowers",
          x: tree.x + Math.cos(a3) * 0.66,
          z: tree.z + Math.sin(a3) * 0.66,
          rotY: r() * Math.PI * 2,
          scale: 1.05,
          inked: false,
        },
        { clearance: 0.14, minWater: 0.18 }
      );
      tryPlace(
        {
          key: `tree:bench:${tree.key}`,
          kind: "bench",
          x: tree.x + 0.82,
          z: tree.z + 0.58,
          rotY: -0.55,
          scale: 0.9,
          shadowRadius: 0.34,
          inked: true,
        },
        { clearance: 0.3, minWater: 0.28 }
      );
    }
  }

  // ── 5. Riverbank botanicals tucked between shoreline boulders ──────────────
  for (let i = 0; i < bankRocks.length; i++) {
    const rock = bankRocks[i]!;
    const r = seeded(world.seed + hashId(rock.key) + 37);
    // Dress roughly half of the bank boulders with irises, ferns, or wildflowers
    const roll = r();
    if (roll > 0.56) continue;
    const kind: DetailKind =
      roll < 0.2 ? "irisClump" : roll < 0.38 ? "fern" : "wildflowers";
    const angle = rock.rotY + (r() - 0.5) * 1.4;
    const dist = 0.24 + r() * 0.2;
    tryPlace(
      {
        key: `bank:botanical:${rock.key}`,
        kind,
        x: rock.x + Math.cos(angle) * dist,
        z: rock.z + Math.sin(angle) * dist,
        rotY: r() * Math.PI * 2,
        scale: (kind === "irisClump" ? 0.88 : 0.82) + r() * 0.28,
        inked: false,
      },
      { clearance: 0.2, minWater: 0.07, rimMargin: 8.55 }
    );
  }

  return out;
}
