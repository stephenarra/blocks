/**
 * Pure, deterministic emergent district clustering helper.
 * Zero-UI core module — decoupled from web layout types, no Math.random or wall-clock timers.
 */

export type VillageDistrictMetric = "manhattan" | "euclidean";

export const DEFAULT_DISTRICT_RADIUS = 4;
export const DEFAULT_DISTRICT_MIN_CLUSTER_SIZE = 2;

export interface VillageDistrictSiteInput {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly footfall?: number;
}

export interface VillageDistrictOptions {
  /** Maximum distance between neighboring sites in a cluster (default: 4). */
  readonly radius?: number;
  /** Distance metric used for clustering (default: "manhattan"). */
  readonly metric?: VillageDistrictMetric;
  /** Minimum number of sites required to emit a district (default: 2). */
  readonly minClusterSize?: number;
}

export interface VillageDistrictSummary {
  readonly id: string;
  readonly kind: string;
  readonly centerX: number;
  readonly centerY: number;
  readonly siteIds: readonly string[];
  readonly score: number;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function safeFootfall(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

function computeDistance(
  a: VillageDistrictSiteInput,
  b: VillageDistrictSiteInput,
  metric: VillageDistrictMetric
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (metric === "euclidean") {
    return Math.hypot(dx, dy);
  }
  return Math.abs(dx) + Math.abs(dy);
}

/**
 * Groups nearby sites into deterministic emergent districts when a connected
 * component has at least `minClusterSize` (default 2) sites within `radius` (default 4).
 */
export function deriveVillageDistricts(
  sites: readonly VillageDistrictSiteInput[],
  options: VillageDistrictOptions = {}
): VillageDistrictSummary[] {
  const radius = Math.max(
    0,
    typeof options.radius === "number" && Number.isFinite(options.radius)
      ? options.radius
      : DEFAULT_DISTRICT_RADIUS
  );
  const metric: VillageDistrictMetric =
    options.metric === "euclidean" ? "euclidean" : "manhattan";
  const minClusterSize = Math.max(
    2,
    typeof options.minClusterSize === "number" &&
      Number.isFinite(options.minClusterSize)
      ? Math.floor(options.minClusterSize)
      : DEFAULT_DISTRICT_MIN_CLUSTER_SIZE
  );

  const sortedSites = [...sites]
    .filter(
      (site) =>
        Number.isFinite(site.x) &&
        Number.isFinite(site.y) &&
        typeof site.id === "string" &&
        site.id.length > 0
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const n = sortedSites.length;
  if (n < minClusterSize) {
    return [];
  }

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) {
      root = parent[root]!;
    }
    let cur = x;
    while (cur !== root) {
      const next = parent[cur]!;
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (ra < rb) {
      parent[rb] = ra;
    } else {
      parent[ra] = rb;
    }
  };

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (computeDistance(sortedSites[i]!, sortedSites[j]!, metric) <= radius) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, VillageDistrictSiteInput[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const list = groups.get(root);
    if (list) {
      list.push(sortedSites[i]!);
    } else {
      groups.set(root, [sortedSites[i]!]);
    }
  }

  const districts: VillageDistrictSummary[] = [];
  for (const cluster of groups.values()) {
    if (cluster.length < minClusterSize) {
      continue;
    }

    let sumX = 0;
    let sumY = 0;
    let score = 0;
    const kindTotals = new Map<string, { weight: number; count: number }>();

    for (const site of cluster) {
      const weight = 1 + safeFootfall(site.footfall);
      sumX += site.x;
      sumY += site.y;
      score += weight;
      const existing = kindTotals.get(site.kind);
      if (existing) {
        existing.weight += weight;
        existing.count += 1;
      } else {
        kindTotals.set(site.kind, { weight, count: 1 });
      }
    }

    let dominantKind = cluster[0]!.kind;
    let bestWeight = -1;
    let bestCount = -1;
    for (const [kind, totals] of kindTotals.entries()) {
      if (
        totals.weight > bestWeight ||
        (totals.weight === bestWeight && totals.count > bestCount) ||
        (totals.weight === bestWeight &&
          totals.count === bestCount &&
          kind < dominantKind)
      ) {
        dominantKind = kind;
        bestWeight = totals.weight;
        bestCount = totals.count;
      }
    }

    const siteIds = cluster.map((site) => site.id);
    districts.push({
      id: `district:${dominantKind}:${siteIds[0]}`,
      kind: dominantKind,
      centerX: round3(sumX / cluster.length),
      centerY: round3(sumY / cluster.length),
      siteIds,
      score: round3(score),
    });
  }

  districts.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return districts;
}
