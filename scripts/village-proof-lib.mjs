/**
 * Pure evidence helpers and strict validation for the live village visual
 * proof.
 *
 * Targets the live `/village?seed=42` village settlement (plain `/village` opens the live village): the core village observation owns residents,
 * decisions, travel, work, cargo, repair sites, commitments and causal events.
 * The web scene exposes it through `window.__villageInspect`; the isolated save lives under
 * `blocks.village.v2`. Kept separate from the Playwright script so
 * normalization, bridge diagnostics, worker tracking, event-category
 * measurement, causal trace summarization and report validation are unit-tested
 * with `node --test` without launching a browser.
 */

export const VILLAGE_PROOF_KIND = "village-proof";
export const VILLAGE_PROOF_VERSION = 3;
export const VILLAGE_GRID_SIZE = 24;
export const VILLAGE_STORAGE_KEY = "blocks.village.v2";
export const VILLAGE_STORAGE_KEY_BY_LAYOUT = Object.freeze({
  "cliffside-harbor": VILLAGE_STORAGE_KEY,
});

export function villageStorageKeyForLayout(layoutId) {
  if (typeof layoutId !== "string" || layoutId.length === 0) {
    return VILLAGE_STORAGE_KEY;
  }
  return VILLAGE_STORAGE_KEY_BY_LAYOUT[layoutId] ?? VILLAGE_STORAGE_KEY;
}
export const LEGACY_PLACE_STORAGE_KEY = "blocks.village.v1";
export const LEGACY_SIM_STORAGE_KEY = "blocks.village.v1.sim";

const EPSILON = 1e-6;
const isFiniteNumber = (value) =>
  typeof value === "number" && Number.isFinite(value);

export const round = (value, digits = 4) => {
  if (!isFiniteNumber(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const clampText = (value, max = 240) =>
  typeof value === "string" ? value.slice(0, max) : null;

/** Exact center of a grid cell on the scene's y=0 pointer plane. */
export function gridCellWorld(cell, size = VILLAGE_GRID_SIZE) {
  if (!cell || !Number.isInteger(cell.x) || !Number.isInteger(cell.z)) {
    return null;
  }
  const safeSize = isFiniteNumber(size) && size > 0 ? size : VILLAGE_GRID_SIZE;
  const offset = (safeSize - 1) * 0.5;
  return { x: cell.x - offset, y: 0, z: cell.z - offset };
}

/**
 * Projects a world point with the camera evidence exposed by live inspection.
 * Matches Three.js PerspectiveCamera.lookAt + setViewOffset vertical shift.
 */
export function projectWorldToScreen(camera, point) {
  if (
    !camera ||
    !camera.position ||
    !camera.target ||
    !camera.viewport ||
    !point ||
    !isFiniteNumber(point.x) ||
    !isFiniteNumber(point.y) ||
    !isFiniteNumber(point.z)
  ) {
    return null;
  }
  const pos = camera.position;
  const tgt = camera.target;
  let fx = tgt.x - pos.x;
  let fy = tgt.y - pos.y;
  let fz = tgt.z - pos.z;
  const fl = Math.hypot(fx, fy, fz);
  if (!(fl > 1e-9)) return null;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  let rx = -fz;
  let ry = 0;
  let rz = fx;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  const zx = -fx;
  const zy = -fy;
  const zz = -fz;
  const ux = zy * rz - zz * ry;
  const uy = zz * rx - zx * rz;
  const uz = zx * ry - zy * rx;
  const dx = point.x - pos.x;
  const dy = point.y - pos.y;
  const dz = point.z - pos.z;
  const xv = dx * rx + dy * ry + dz * rz;
  const yv = dx * ux + dy * uy + dz * uz;
  const depth = dx * fx + dy * fy + dz * fz;
  if (!(depth > 1e-6)) return null;
  const width = camera.viewport.width;
  const height = camera.viewport.height;
  if (!(width > 0 && height > 0)) return null;
  const fov = isFiniteNumber(camera.fov) ? camera.fov : 38;
  const tanHalf = Math.tan((fov * Math.PI) / 360);
  const aspect = width / height;
  const offsetY = isFiniteNumber(camera.viewOffsetY) ? camera.viewOffsetY : 0;
  const ndcX = xv / (aspect * tanHalf * depth);
  const ndcY = yv / (tanHalf * depth) + (2 * offsetY) / height;
  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (1 - (ndcY * 0.5 + 0.5)) * height,
    ndcX,
    ndcY,
    depth,
  };
}

function normalizeCell(cell) {
  if (!cell || !isFiniteNumber(cell.x) || !isFiniteNumber(cell.z)) {
    return null;
  }
  return { x: Math.round(cell.x), z: Math.round(cell.z) };
}

/**
 * Resolves the editable bridge cell targeted by the public Build tool from
 * explicit resolved bridge placements. There is no primary-crossing election.
 */
export function resolveBridgeCell(inspection, targetCell = null) {
  const bridges = Array.isArray(inspection?.bridges)
    ? inspection.bridges
    : Array.isArray(inspection?.graph?.bridges)
      ? inspection.graph.bridges
      : [];
  const target = normalizeCell(targetCell);
  if (target) {
    const targetKey = `${target.x},${target.z}`;
    const match = bridges.find((entry) => {
      const cell = normalizeCell(entry?.cells?.[0]) ?? normalizeCell(entry?.cell);
      return cell && `${cell.x},${cell.z}` === targetKey;
    });
    if (match) {
      const cell = normalizeCell(match.cells?.[0]) ?? normalizeCell(match.cell);
      return {
        ...cell,
        bridgeId: match.id,
        source: "layout-target-bridge",
      };
    }
  }
  const openBridge = bridges.find((bridge) => bridge?.open !== false);
  const bridge = openBridge ?? bridges[0] ?? null;
  const fromBridge = bridge?.cells
    ? normalizeCell(bridge.cells[0])
    : null;
  const fromStr =
    typeof bridge?.cell === "string"
      ? normalizeCell({
          x: Number(bridge.cell.split(",")[0]),
          z: Number(bridge.cell.split(",")[1]),
        })
      : normalizeCell(bridge?.cell);
  const explicit = normalizeCell(inspection?.bridgeCell);
  const cell = fromBridge ?? explicit ?? fromStr;
  if (!cell) return null;
  return {
    ...cell,
    bridgeId: bridge?.id ?? `bridge:${cell.x},${cell.z}`,
    source: fromBridge
      ? "graph-bridge-placement"
      : explicit
        ? "scene-bridge-cell"
        : "scene-bridge-cell",
  };
}

export function resolveBridgeSiteId(sample, cell = null) {
  if (typeof cell?.bridgeId === "string" && cell.bridgeId.length > 0) {
    return cell.bridgeId;
  }
  const resolved = cell ?? resolveBridgeCell(sample);
  if (typeof resolved?.bridgeId === "string" && resolved.bridgeId.length > 0) {
    return resolved.bridgeId;
  }
  const placementId = sample?.place?.placements?.[0]?.id;
  if (typeof placementId === "string" && placementId.length > 0) {
    return placementId;
  }
  const edgeId = sample?.core?.bridgeEdges?.[0]?.id;
  if (typeof edgeId === "string" && edgeId.length > 0) {
    return edgeId.replace(/^edge:/, "");
  }
  return resolved ? `bridge:${resolved.x},${resolved.z}` : null;
}

function copyNumericRecord(record) {
  const out = {};
  if (!record || typeof record !== "object") return out;
  for (const [key, value] of Object.entries(record)) {
    if (isFiniteNumber(value)) out[key] = round(value, 4);
  }
  return out;
}

function totalRecord(record) {
  if (!record || typeof record !== "object") return 0;
  let total = 0;
  for (const value of Object.values(record)) {
    if (isFiniteNumber(value)) total += value;
  }
  return round(total, 4);
}

function normalizeStores(sample) {
  const stores = Array.isArray(sample?.core?.stores)
    ? sample.core.stores
    : Array.isArray(sample?.stores)
      ? sample.stores
      : [];
  return stores.map((store) => ({
    siteId: store.siteId ?? null,
    nodeId: store.nodeId ?? null,
    cargo: copyNumericRecord(store.cargo),
    committed: copyNumericRecord(store.committed),
    available: copyNumericRecord(store.available),
  }));
}

function normalizeSites(sample) {
  const workSites = Array.isArray(sample?.workSites) ? sample.workSites : [];
  return workSites.map((site) => ({
    id: site.id,
    kind: site.kind ?? null,
    label: site.label ?? null,
    cell: normalizeCell(site.cell),
    active: site.active === true,
    waiting: site.waiting === true,
    progress: round(site.progress),
    workerIds: Array.isArray(site.workerIds) ? [...site.workerIds] : [],
    blockedReason: clampText(site.blockedReason, 200),
  }));
}

function normalizeCoreSites(sample) {
  const sites = Array.isArray(sample?.core?.sites)
    ? sample.core.sites
    : Array.isArray(sample?.sites)
      ? sample.sites
      : [];
  return sites.map((site) => ({
    id: site.id,
    kind: site.kind ?? null,
    nodeIds: Array.isArray(site.nodeIds) ? [...site.nodeIds] : [],
    ruleType: site.rule?.type ?? null,
    workSeconds: round(site.rule?.workSeconds),
    progressSeconds: round(site.progressSeconds),
    completed: isFiniteNumber(site.completed) ? site.completed : 0,
    workerId: site.workerId ?? null,
    passable: site.passable ?? null,
    label: site.label ?? null,
  }));
}

function normalizeBridges(sample) {
  const bridges = Array.isArray(sample?.bridges)
    ? sample.bridges
    : Array.isArray(sample?.graph?.bridges)
      ? sample.graph.bridges
      : [];
  return bridges.map((bridge) => ({
    id: bridge.id ?? null,
    cells: Array.isArray(bridge.cells)
      ? bridge.cells.map(normalizeCell).filter(Boolean)
      : [],
    open: bridge.open !== false,
  }));
}

function normalizeBridgeEdges(sample) {
  const edges = Array.isArray(sample?.core?.bridgeEdges)
    ? sample.core.bridgeEdges
    : Array.isArray(sample?.core?.graph?.edges)
      ? sample.core.graph.edges.filter(
          (edge) =>
            edge?.kind === "bridge" || String(edge?.id ?? "").startsWith("edge:bridge")
        )
      : [];
  return edges.map((edge) => ({
    id: edge.id,
    kind: edge.kind ?? "bridge",
    from: edge.from ?? null,
    to: edge.to ?? null,
    passable: edge.passable === true,
  }));
}

function normalizeRenderedResident(rendered) {
  if (!rendered) return null;
  return {
    id: rendered.id,
    x: round(rendered.x),
    y: round(rendered.y),
    z: round(rendered.z),
    gridX: round(rendered.gridX),
    gridZ: round(rendered.gridZ),
    yaw: round(rendered.yaw),
    moving: rendered.moving === true,
    activity: rendered.activity ?? null,
    cargo: rendered.cargo ?? null,
    cargoLabel: rendered.cargoLabel ?? null,
    cargoAmount: round(rendered.cargoAmount),
    gesture: rendered.gesture ?? null,
    workSiteId: rendered.workSiteId ?? null,
    workAction: rendered.workAction ?? null,
    workProgress: round(rendered.workProgress),
    onBridge: rendered.onBridge === true,
    waiting: rendered.waiting === true,
    visible: rendered.visible === true,
  };
}

function normalizePlacements(rawPlacements) {
  if (!Array.isArray(rawPlacements)) return [];
  return rawPlacements
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
      if (!id) return null;
      const cells = Array.isArray(raw.cells)
        ? raw.cells.map(normalizeCell).filter(Boolean)
        : [];
      const endpoints = Array.isArray(raw.endpoints)
        ? raw.endpoints.map(normalizeCell).filter(Boolean)
        : [];
      return {
        id,
        kind: raw.kind === "bridge" ? "bridge" : raw.kind ?? null,
        cells,
        endpoints,
        approach: normalizeCell(raw.approach),
        facing: isFiniteNumber(raw.facing) ? round(raw.facing, 6) : null,
        variant: raw.variant ?? null,
        status: raw.status === "damaged" ? "damaged" : "open",
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function normalizeSample(sample) {
  if (!sample) return null;
  const core = sample.core ?? sample.observation?.core ?? null;
  const bridgeEdges = normalizeBridgeEdges({ core });
  const pendingCompletions = Array.isArray(core?.pendingCompletions)
    ? core.pendingCompletions
    : Array.isArray(sample?.pendingCompletions)
      ? sample.pendingCompletions
      : [];
  const pendingCompletionIds = pendingCompletions
    .map((completion) =>
      typeof completion === "string"
        ? completion
        : completion && typeof completion.id === "string"
          ? completion.id
          : null
    )
    .filter(Boolean);
  const coreCompact = core
    ? {
        schemaVersion: core.schemaVersion ?? null,
        seed: core.seed ?? null,
        tick: core.tick ?? null,
        elapsedSeconds: round(core.elapsedSeconds),
        fixedStepSeconds: core.fixedStepSeconds ?? null,
        graphVersion: core.graphVersion ?? null,
        environmentRevision: core.environmentRevision ?? null,
        pendingCompletionIds,
        edgeCount:
          isFiniteNumber(core.graph?.edges?.length)
            ? core.graph.edges.length
            : isFiniteNumber(core.edgeCount)
              ? core.edgeCount
              : null,
        graphNodes: Array.isArray(core.graphNodes)
          ? core.graphNodes.filter(
              (nodeId) => typeof nodeId === "string" && nodeId.length > 0
            )
          : Array.isArray(core.graph?.nodes)
            ? core.graph.nodes.filter(
                (nodeId) => typeof nodeId === "string" && nodeId.length > 0
              )
            : null,
        bridgeEdges,
        sites: normalizeCoreSites({ core }),
        stores: normalizeStores({ core }),
        residents: Array.isArray(core.residents) ? core.residents : [],
        commitments: Array.isArray(core.commitments)
          ? round(core.commitments.length)
          : isFiniteNumber(core.commitmentsCount)
            ? core.commitmentsCount
            : null,
        ledger: core.ledger
          ? {
              initialStored: copyNumericRecord(core.ledger.initialStored),
              produced: copyNumericRecord(core.ledger.produced),
              delivered: copyNumericRecord(core.ledger.delivered),
              withdrawn: copyNumericRecord(core.ledger.withdrawn),
              consumed: copyNumericRecord(core.ledger.consumed),
              lost: copyNumericRecord(core.ledger.lost),
            }
          : null,
        totals: core.totals
          ? {
              stored: copyNumericRecord(core.totals.stored),
              carried: copyNumericRecord(core.totals.carried),
              committed: copyNumericRecord(core.totals.committed),
              available: copyNumericRecord(core.totals.available),
            }
          : null,
        lastEventId: core.lastEventId ?? null,
      }
    : null;
  return {
    mode: sample.mode ?? "village",
    size: isFiniteNumber(sample.size) ? sample.size : VILLAGE_GRID_SIZE,
    wallMs: isFiniteNumber(sample.wallMs) ? sample.wallMs : null,
    simTime: round(sample.simTime ?? core?.elapsedSeconds, 4),
    simSpeed: sample.simSpeed ?? null,
    seed: sample.seed ?? null,
    preset: sample.preset ?? null,
    tool: sample.tool ?? null,
    hudHidden: sample.hudHidden === true,
    bridgeOpen: sample.bridgeOpen === true,
    bridgeCell: normalizeCell(sample.bridgeCell),
    bridges: normalizeBridges(sample),
    graph: sample.graph
      ? {
          bridgeOpen: sample.graph.bridgeOpen === true,
          connected: sample.graph.connected === true,
          nodes: isFiniteNumber(sample.graph.nodes)
            ? sample.graph.nodes
            : sample.graph.nodes?.length ?? null,
          edges: isFiniteNumber(sample.graph.edges)
            ? sample.graph.edges
            : sample.graph.edges?.length ?? null,
          summary: clampText(sample.graph.summary, 200),
        }
      : null,
    residents: Array.isArray(sample.residents)
      ? sample.residents.map((resident) => ({
          id: resident.id,
          name: resident.name ?? null,
          species: resident.species ?? null,
          x: round(resident.x),
          z: round(resident.z),
          yaw: round(resident.yaw),
          moving: resident.moving === true,
          activity: resident.activity ?? null,
          cargo: resident.cargo ?? null,
          cargoLabel: resident.cargoLabel ?? null,
          cargoAmount: round(resident.cargoAmount),
          workSiteId: resident.workSiteId ?? null,
          workAction: resident.workAction ?? null,
          workProgress: round(resident.workProgress),
          gesture: resident.gesture ?? null,
          onBridge: resident.onBridge === true,
          waiting: resident.waiting === true,
        }))
      : [],
    workSites: normalizeSites({ workSites: sample.workSites }),
    sites: coreCompact?.sites ?? [],
    stores: coreCompact?.stores ?? normalizeStores(sample),
    cargo: sample.cargo
      ? {
          carried: round(sample.cargo.carried),
          waiting: round(sample.cargo.waiting),
          delivered: round(sample.cargo.delivered),
          spoiled: round(sample.cargo.spoiled),
        }
      : null,
    production: copyNumericRecord(sample.production),
    deliveries: isFiniteNumber(sample.deliveries) ? sample.deliveries : 0,
    ledger: coreCompact?.ledger ?? null,
    totals: coreCompact?.totals ?? null,
    renderedResidents: Array.isArray(sample.renderedResidents)
      ? sample.renderedResidents.map((resident) => ({
          ...normalizeRenderedResident(resident),
          id: resident.id,
        }))
      : [],
    place: sample.place
      ? {
          v: sample.place.v ?? null,
          seed: sample.place.seed ?? null,
          preset: sample.place.preset ?? "island",
          heights: sample.place.heights ? { ...sample.place.heights } : {},
          revision: isFiniteNumber(sample.place.revision)
            ? sample.place.revision
            : 0,
          placements: normalizePlacements(sample.place.placements),
          appliedCompletionIds: Array.isArray(sample.place.appliedCompletionIds)
            ? sample.place.appliedCompletionIds.filter(
                (entry) => typeof entry === "string" && entry.length > 0
              )
            : [],
          trees: Array.isArray(sample.place.trees)
            ? sample.place.trees.length
            : isFiniteNumber(sample.place.trees)
              ? sample.place.trees
              : null,
          treeCells: Array.isArray(sample.place.trees)
            ? sample.place.trees
                .map((tree) =>
                  typeof tree === "string"
                    ? tree
                    : tree && isFiniteNumber(tree.x) && isFiniteNumber(tree.z)
                      ? `${tree.x},${tree.z}`
                      : null
                )
                .filter((entry) => typeof entry === "string")
            : [],
          bridges: Array.isArray(sample.place.bridges)
            ? sample.place.bridges.map((bridge) => ({
                id: bridge.id ?? null,
                open: bridge.open !== false,
                cells: Array.isArray(bridge.cells)
                  ? bridge.cells.map(normalizeCell).filter(Boolean)
                  : [],
              }))
            : [],
        }
      : null,
    core: coreCompact,
    eventsCount: sample.eventsCount ?? null,
    lastEventId: coreCompact?.lastEventId ?? sample.lastEventId ?? null,
  };
}

/** Height of an editable cell from the inspected place height map. */
export function cellHeight(sample, cell) {
  if (!sample || !cell) return null;
  const raw = sample.place?.heights?.[`${cell.x},${cell.z}`];
  return isFiniteNumber(raw) ? raw : 0;
}

/** Explicit placement (bridge or typed structure) occupying a footprint cell. */
export function placementAtCell(sample, cell) {
  const target = normalizeCell(cell);
  if (!sample || !target) return null;
  const placements = Array.isArray(sample.place?.placements)
    ? sample.place.placements
    : [];
  for (const placement of placements) {
    if (!placement || typeof placement !== "object") continue;
    const cells = Array.isArray(placement.cells) ? placement.cells : [];
    if (
      cells.some((entry) => {
        const normalized = normalizeCell(entry);
        return (
          normalized &&
          normalized.x === target.x &&
          normalized.z === target.z
        );
      })
    ) {
      return placement;
    }
  }
  return null;
}

/**
 * Summary of the live crossing state distinguishing an explicit damage marker
 * (crossing identity + repair site/edge retained) from demolition (crossing
 * removed permanently). Reads normalized or raw live-inspection samples.
 */
export function bridgeDiagnostics(sample, bridgeSiteId = null) {
  if (!sample) return null;
  const sampleSize = isFiniteNumber(sample.size) ? sample.size : VILLAGE_GRID_SIZE;
  const viewBridges = Array.isArray(sample.bridges)
    ? sample.bridges
    : Array.isArray(sample.graph?.bridges)
      ? sample.graph.bridges
      : [];
  const rawCore = sample.core ?? sample.observation?.core ?? null;
  const coreBridgeEdges = normalizeBridgeEdges({ core: rawCore });
  const allCoreSites = normalizeCoreSites({ core: rawCore });
  const allWorkSites = normalizeSites({ sample });
  const allBridgeCoreSites = allCoreSites.filter((site) => site.kind === "bridge");
  const allBridgeWorkSites = allWorkSites.filter((site) => site.kind === "bridge");
  const placements = normalizePlacements(sample.place?.placements);
  const resolvedSiteId =
    bridgeSiteId ??
    viewBridges[0]?.id ??
    placements[0]?.id ??
    coreBridgeEdges[0]?.id?.replace(/^edge:/, "") ??
    null;
  const matchingPlacement = resolvedSiteId
    ? placements.find((placement) => placement.id === resolvedSiteId) ?? null
    : placements[0] ?? null;
  const matchingViewBridge = resolvedSiteId
    ? viewBridges.find((bridge) => bridge.id === resolvedSiteId) ?? null
    : viewBridges[0] ?? null;
  const matchingBridgeEdge = resolvedSiteId
    ? coreBridgeEdges.find(
        (edge) =>
          edge.id === `edge:${resolvedSiteId}` ||
          edge.id === resolvedSiteId
      ) ?? null
    : coreBridgeEdges[0] ?? null;
  const bridgeCoreSites = resolvedSiteId
    ? allCoreSites.filter((site) => site.id === resolvedSiteId)
    : allBridgeCoreSites;
  const bridgeWorkSites = resolvedSiteId
    ? allWorkSites.filter((site) => site.id === resolvedSiteId)
    : allBridgeWorkSites;
  const siteIdCell = (() => {
    if (typeof resolvedSiteId !== "string") return null;
    const match = /^bridge:(-?\d+),(-?\d+)$/.exec(resolvedSiteId);
    if (!match) return null;
    return { x: Number(match[1]), z: Number(match[2]) };
  })();
  const cell =
    (matchingViewBridge?.cells?.[0]
      ? normalizeCell(matchingViewBridge.cells[0])
      : null) ??
    (matchingPlacement?.cells?.[0]
      ? normalizeCell(matchingPlacement.cells[0])
      : null) ??
    siteIdCell ??
    normalizeCell(sample.bridgeCell);
  const height =
    cell && sample.place?.heights
      ? isFiniteNumber(sample.place.heights[`${cell.x},${cell.z}`])
        ? sample.place.heights[`${cell.x},${cell.z}`]
        : 0
      : null;
  const appliedCompletionIds = Array.isArray(sample.place?.appliedCompletionIds)
    ? sample.place.appliedCompletionIds.filter(
        (entry) => typeof entry === "string" && entry.length > 0
      )
    : [];
  const pendingCompletionIds = Array.isArray(sample.core?.pendingCompletionIds)
    ? [...sample.core.pendingCompletionIds]
    : Array.isArray(rawCore?.pendingCompletions)
      ? rawCore.pendingCompletions
          .map((completion) =>
            typeof completion === "string" ? completion : completion?.id ?? null
          )
          .filter((entry) => typeof entry === "string" && entry.length > 0)
      : [];
  return {
    size: sampleSize,
    tool: sample.tool ?? null,
    simTime: round(sample.simTime ?? rawCore?.elapsedSeconds),
    tick: sample.core?.tick ?? rawCore?.tick ?? null,
    bridgeSiteId: resolvedSiteId,
    placementId: matchingPlacement?.id ?? resolvedSiteId,
    placementStatus: matchingPlacement?.status ??
      (matchingViewBridge
        ? matchingViewBridge.open !== false
          ? "open"
          : "damaged"
        : null),
    environmentRevision:
      sample.place?.revision ??
      rawCore?.environmentRevision ??
      sample.core?.environmentRevision ??
      null,
    appliedCompletionIds,
    pendingCompletionIds,
    bridgeCell: cell,
    bridgeOpen: resolvedSiteId
      ? Boolean(matchingViewBridge && matchingViewBridge.open !== false)
      : sample.bridgeOpen === true,
    graphBridgeOpen: resolvedSiteId
      ? Boolean(
          matchingViewBridge &&
            matchingViewBridge.open !== false &&
            sample.graph?.bridgeOpen === true
        )
      : sample.graph?.bridgeOpen === true,
    connected: sample.graph?.connected === true,
    viewBridgePresent: Boolean(matchingViewBridge),
    viewBridgeOpen: matchingViewBridge ? matchingViewBridge.open !== false : false,
    repairSitePresent:
      bridgeCoreSites.length > 0 || bridgeWorkSites.length > 0,
    coreBridgeSiteCount: bridgeCoreSites.length,
    coreBridgeEdgePresent: Boolean(matchingBridgeEdge),
    coreBridgeEdgePassable: matchingBridgeEdge?.passable === true,
    coreBridgeEdgeId: matchingBridgeEdge?.id ?? null,
    coreBridgeEdgeCount: coreBridgeEdges.length,
    bridgeSitePassable: bridgeCoreSites.length
      ? bridgeCoreSites.every((site) => site.passable === true)
      : null,
    bridgeSiteCompleted: bridgeCoreSites[0]?.completed ?? null,
    bridgeSiteProgressSeconds: bridgeCoreSites[0]?.progressSeconds ?? null,
    bridgeWorkSiteProgress: bridgeWorkSites[0]?.progress ?? null,
    bridgeSiteWorkerIds: bridgeWorkSites[0]?.workerIds ?? [],
    bridgeSiteBlockedReason: bridgeWorkSites[0]?.blockedReason ?? null,
    placeHeightAtBridge: height,
    deliveries: sample.deliveries ?? 0,
    ledger: rawCore?.ledger
      ? {
          withdrawn: copyNumericRecord(rawCore.ledger.withdrawn),
          consumed: copyNumericRecord(rawCore.ledger.consumed),
          lost: copyNumericRecord(rawCore.ledger.lost),
        }
      : sample.ledger
        ? {
            withdrawn: copyNumericRecord(sample.ledger.withdrawn),
            consumed: copyNumericRecord(sample.ledger.consumed),
            lost: copyNumericRecord(sample.ledger.lost),
          }
        : null,
  };
}

function findResident(sample, id) {
  const views = Array.isArray(sample?.residents) ? sample.residents : [];
  const view = views.find((resident) => resident?.id === id) ?? null;
  const coreResidents = Array.isArray(sample?.core?.residents)
    ? sample.core.residents
    : Array.isArray(sample?.coreResidents)
      ? sample.coreResidents
      : [];
  const core = coreResidents.find((resident) => resident?.id === id) ?? null;
  const rendered = Array.isArray(sample?.renderedResidents)
    ? sample.renderedResidents.find((resident) => resident?.id === id) ?? null
    : null;
  return { view, core, rendered };
}

function siteForResident(sample, view, core) {
  const sites = Array.isArray(sample?.workSites) ? sample.workSites : [];
  const coreSites = Array.isArray(sample?.core?.sites) ? sample.core.sites : [];
  const siteId =
    view?.workSiteId ??
    (core?.task?.kind === "work" ? core.task.siteId : null) ??
    (core?.task?.kind === "deliver" ? core.task.storeId : null) ??
    null;
  if (siteId) {
    const found = sites.find((site) => site?.id === siteId);
    if (found) return found;
    const coreSite = coreSites.find((site) => site?.id === siteId);
    if (coreSite) {
      return {
        id: coreSite.id,
        kind: coreSite.kind,
        label: coreSite.label ?? coreSite.kind,
        nodeIds: coreSite.nodeIds ?? [],
        active: coreSite.workerId !== null,
        waiting: false,
        progress: coreSite.progressSeconds ?? 0,
        workerIds: coreSite.workerId ? [coreSite.workerId] : [],
        blockedReason: coreSite.passable === false ? "bridge closed" : null,
      };
    }
  }
  if (view?.id) {
    const coreSite = coreSites.find((site) => site?.workerId === view.id);
    if (coreSite) {
      return {
        id: coreSite.id,
        kind: coreSite.kind,
        label: coreSite.label ?? coreSite.kind,
        nodeIds: coreSite.nodeIds ?? [],
        active: true,
        waiting: false,
        progress: coreSite.progressSeconds ?? 0,
        workerIds: [view.id],
        blockedReason: null,
      };
    }
  }
  return null;
}

/**
 * Picks one actual resident already assigned to ordinary produce work. Garden
 * sites are preferred, then fishing; bridge repair workers are never chosen as
 * the ordinary baseline/resumed worker.
 */
export function selectTrackedWorker(sample) {
  if (!sample) return null;
  const residents = Array.isArray(sample.residents) ? sample.residents : [];
  const sites = Array.isArray(sample.workSites) ? sample.workSites : [];
  const sitesById = new Map(sites.map((site) => [site.id, site]));
  const coreResidents = Array.isArray(sample?.core?.residents)
    ? sample.core.residents
    : [];
  const coreById = new Map(coreResidents.map((resident) => [resident.id, resident]));
  const candidates = [];
  for (const resident of residents) {
    if (!resident || typeof resident.id !== "string") continue;
    const core = coreById.get(resident.id) ?? null;
    const task = core?.task ?? null;
    const siteId =
      resident.workSiteId ??
      (task?.kind === "work" ? task.siteId : null) ??
      null;
    const site = siteId ? sitesById.get(siteId) ?? null : null;
    const kind = site?.kind ?? null;
    if (kind === "bridge") continue;
    if (
      task?.kind === "work" &&
      typeof task.siteId === "string" &&
      task.siteId.startsWith("bridge:")
    ) {
      continue;
    }
    let score = 0;
    if (kind === "garden") score += 100;
    else if (kind === "fishing") score += 85;
    else if (kind && kind !== "store") score += 60;
    if (task?.kind === "work") score += 30;
    if (task?.kind === "deliver") score += 12;
    if (task?.phase === "working" || resident.workProgress !== null) score += 10;
    if (resident.activity === "working") score += 8;
    if (resident.workSiteId) score += 5;
    if (score > 0) {
      candidates.push({
        score,
        worker: {
          id: resident.id,
          name: resident.name ?? core?.name ?? resident.id,
          species: resident.species ?? null,
          siteId,
          siteKind: kind,
          workSiteId: siteId,
          role: kind
            ? `${kind}:${resident.workAction ?? resident.activity ?? "worker"}`
            : "worker",
          identityKey: `resident:${resident.id}`,
        },
      });
    }
  }
  candidates.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.worker.id.localeCompare(right.worker.id);
  });
  if (candidates.length > 0) return candidates[0].worker;
  const worker = residents.find(
    (resident) =>
      typeof resident?.id === "string" &&
      resident.activity !== "idle" &&
      (resident.workSiteId ||
        resident.workAction === "deliver" ||
        resident.activity === "delivering")
  );
  if (!worker) return null;
  const core = coreById.get(worker.id) ?? null;
  return {
    id: worker.id,
    name: worker.name ?? core?.name ?? worker.id,
    species: worker.species ?? null,
    siteId: worker.workSiteId ?? null,
    siteKind: null,
    workSiteId: worker.workSiteId ?? null,
    role: "resident",
    identityKey: `resident:${worker.id}`,
  };
}

/** Picks the resident currently assigned to the crossing repair site. */
export function selectRepairWorker(sample, bridgeSiteId) {
  if (!sample || !bridgeSiteId) return null;
  const coreResidents = Array.isArray(sample?.core?.residents)
    ? sample.core.residents
    : [];
  const views = Array.isArray(sample?.residents) ? sample.residents : [];
  const viewsById = new Map(views.map((resident) => [resident.id, resident]));
  for (const core of coreResidents) {
    if (!core || typeof core.id !== "string") continue;
    const view = viewsById.get(core.id) ?? null;
    const task = core.task ?? null;
    const viewSite = view?.workSiteId ?? null;
    if (
      (task?.kind === "work" && task.siteId === bridgeSiteId) ||
      viewSite === bridgeSiteId
    ) {
      return {
        id: core.id,
        name: core.name ?? view?.name ?? core.id,
        species: view?.species ?? null,
        siteId: bridgeSiteId,
        siteKind: "bridge",
        workSiteId: bridgeSiteId,
        role: "bridge:repair",
        identityKey: `resident:${core.id}`,
        taskKind: task?.kind ?? null,
        taskPhase: task?.phase ?? null,
      };
    }
  }
  return null;
}

/** Picks an ordinary produce worker (non-bridge) currently performing work. */
export function selectResumedWorker(sample, bridgeSiteId) {
  if (!sample) return null;
  const sites = Array.isArray(sample.workSites) ? sample.workSites : [];
  const sitesById = new Map(sites.map((site) => [site.id, site]));
  const coreResidents = Array.isArray(sample?.core?.residents)
    ? sample.core.residents
    : [];
  const coreById = new Map(coreResidents.map((resident) => [resident.id, resident]));
  const residents = Array.isArray(sample.residents) ? sample.residents : [];
  const candidates = [];
  for (const resident of residents) {
    if (!resident || typeof resident.id !== "string") continue;
    if (resident.activity !== "working") continue;
    const core = coreById.get(resident.id) ?? null;
    const task = core?.task ?? null;
    const siteId = resident.workSiteId ?? task?.siteId ?? null;
    if (!siteId || siteId === bridgeSiteId) continue;
    if (task?.kind === "work" && task.phase !== "working") continue;
    const site = sitesById.get(siteId) ?? null;
    const kind = site?.kind ?? null;
    if (kind === "bridge" || kind === "store") continue;
    const progress = resident.workProgress ?? 0;
    if (!(progress > 0)) continue;
    const score =
      (kind === "garden" ? 100 : kind === "fishing" ? 85 : 50) +
      progress * 10;
    candidates.push({
      score,
      worker: {
        id: resident.id,
        name: resident.name ?? core?.name ?? resident.id,
        species: resident.species ?? null,
        siteId,
        siteKind: kind,
        workSiteId: siteId,
        role: kind ? `${kind}:${resident.workAction ?? "working"}` : "worker",
        identityKey: `resident:${resident.id}`,
      },
    });
  }
  candidates.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.worker.id.localeCompare(right.worker.id);
  });
  return candidates[0]?.worker ?? null;
}

export function updateTrackedWorker(tracked, sample) {
  if (!tracked) return selectTrackedWorker(sample);
  const { view, core } = findResident(sample, tracked.id);
  const site = siteForResident(sample, view, core);
  const siteId = site?.id ?? view?.workSiteId ?? tracked.workSiteId ?? null;
  const siteKind = site?.kind ?? tracked.siteKind ?? null;
  return {
    ...tracked,
    name: view?.name ?? core?.name ?? tracked.name,
    species: view?.species ?? tracked.species ?? null,
    siteId,
    siteKind,
    workSiteId: siteId,
    role: siteKind
      ? `${siteKind}:${view?.workAction ?? view?.activity ?? tracked.role ?? "worker"}`
      : tracked.role,
  };
}

function summarizeTask(task) {
  if (!task || typeof task !== "object") return null;
  return {
    kind: task.kind ?? null,
    phase: task.phase ?? null,
    siteId: task.siteId ?? null,
    storeId: task.storeId ?? null,
    workNodeId: task.workNodeId ?? null,
    reason: clampText(task.reason, 160),
    inputStoreId: task.inputStoreId ?? null,
    commitmentCount: Array.isArray(task.inputCommitmentIds)
      ? task.inputCommitmentIds.length
      : null,
  };
}

function summarizeTravel(travel) {
  if (!travel || typeof travel !== "object") return null;
  return {
    targetNodeId: travel.targetNodeId ?? null,
    pathLength: Array.isArray(travel.path) ? travel.path.length : null,
    edgeIds: Array.isArray(travel.edgeIds) ? [...travel.edgeIds] : [],
    legRemainingSeconds: round(travel.legRemainingSeconds, 3),
  };
}

function summarizeCarried(carried) {
  if (!carried || typeof carried !== "object") return {};
  return copyNumericRecord(carried);
}

export function trackedWorkerSnapshot(sample, tracked) {
  if (!tracked || !sample) return null;
  const { view, core, rendered } = findResident(sample, tracked.id);
  const site = siteForResident(sample, view, core);
  return {
    id: tracked.id,
    identityKey: tracked.identityKey,
    name: view?.name ?? core?.name ?? tracked.name,
    species: view?.species ?? tracked.species ?? null,
    siteId: site?.id ?? tracked.siteId ?? null,
    siteKind: site?.kind ?? tracked.siteKind ?? null,
    view: view
      ? {
          id: view.id,
          name: view.name ?? null,
          species: view.species ?? null,
          x: round(view.x),
          z: round(view.z),
          yaw: round(view.yaw),
          moving: view.moving === true,
          activity: view.activity ?? null,
          cargo: view.cargo ?? null,
          cargoLabel: view.cargoLabel ?? null,
          cargoAmount: round(view.cargoAmount),
          workSiteId: view.workSiteId ?? null,
          workAction: view.workAction ?? null,
          workProgress: round(view.workProgress),
          gesture: view.gesture ?? null,
          onBridge: view.onBridge === true,
          waiting: view.waiting === true,
        }
      : null,
    rendered: rendered ? normalizeRenderedResident(rendered) : null,
    core: core
      ? {
          id: core.id,
          name: core.name ?? null,
          homeNodeId: core.homeNodeId ?? null,
          nodeId: core.nodeId ?? null,
          capacity: core.capacity ?? null,
          carried: summarizeCarried(core.carried),
          carriedTotal: round(totalRecord(core.carried)),
          hunger: round(core.hunger),
          task: summarizeTask(core.task),
          travel: summarizeTravel(core.travel),
          lastEventId: core.lastEventId ?? null,
        }
      : null,
    site: site
      ? {
          id: site.id,
          kind: site.kind ?? null,
          label: site.label ?? null,
          nodeIds: Array.isArray(site.nodeIds) ? [...site.nodeIds] : undefined,
          cell: normalizeCell(site.cell),
          active: site.active === true,
          waiting: site.waiting === true,
          progress: round(site.progress),
          workerIds: Array.isArray(site.workerIds) ? [...site.workerIds] : [],
          blockedReason: clampText(site.blockedReason, 200),
        }
      : null,
  };
}

/** Working/decision state of one tracked resident at a normalized sample. */
export function workerWorkingState(sample, tracked) {
  if (!sample || !tracked) return null;
  const { view, core } = findResident(sample, tracked.id);
  const site = siteForResident(sample, view, core);
  const siteId = site?.id ?? view?.workSiteId ?? tracked.siteId ?? null;
  const coreSite = Array.isArray(sample.core?.sites)
    ? sample.core.sites.find((entry) => entry.id === (site?.id ?? siteId)) ?? null
    : null;
  const task = core?.task ?? null;
  const progressSeconds =
    coreSite && isFiniteNumber(coreSite.progressSeconds)
      ? coreSite.progressSeconds
      : null;
  const workSeconds =
    coreSite && isFiniteNumber(coreSite.workSeconds)
      ? coreSite.workSeconds
      : null;
  const fraction =
    progressSeconds !== null && workSeconds > 0
      ? progressSeconds / workSeconds
      : view?.workProgress ?? null;
  const working =
    task?.kind === "work" &&
    task.phase === "working" &&
    view?.activity === "working" &&
    !view?.waiting &&
    !view?.moving;
  const carried = summarizeCarried(core?.carried);
  return {
    worker: {
      id: tracked.id,
      name: view?.name ?? core?.name ?? tracked.name,
      species: view?.species ?? tracked.species ?? null,
      activity: view?.activity ?? null,
      workSiteId: view?.workSiteId ?? siteId,
      workAction: view?.workAction ?? null,
      workProgress: round(view?.workProgress),
      waiting: view?.waiting === true,
      onBridge: view?.onBridge === true,
      cargo: view?.cargo ?? null,
      cargoLabel: view?.cargoLabel ?? null,
      cargoAmount: round(view?.cargoAmount),
      task,
      travel: summarizeTravel(core?.travel),
      nodeId: core?.nodeId ?? null,
      carried,
      carriedTotal: round(totalRecord(carried)),
    },
    site,
    coreSite,
    task,
    progressSeconds: round(progressSeconds),
    workSeconds: round(workSeconds),
    fraction: round(fraction),
    working,
    waiting: view?.waiting === true || task?.kind === "idle",
    activity: view?.activity ?? null,
    carriedMaterials: carried.materials ?? 0,
  };
}

/** Visible/open/blocked response for one resident and the work-site status. */
export function workerResponseFor(sample, tracked) {
  if (!sample || !tracked) return null;
  const state = workerWorkingState(sample, tracked);
  const { view, core, rendered } = findResident(sample, tracked.id);
  const sites = Array.isArray(sample.workSites) ? sample.workSites : [];
  const trackedSite =
    sites.find(
      (site) =>
        site.id === (tracked.workSiteId ?? tracked.siteId) ||
        (Array.isArray(site.workerIds) && site.workerIds.includes(tracked.id))
    ) ?? state?.site ?? null;
  const reason =
    state?.task?.reason ??
    trackedSite?.blockedReason ??
    view?.workAction ??
    null;
  const reasonText = String(reason ?? "");
  const waiting = view?.waiting === true || rendered?.waiting === true;
  const blocked = Boolean(
    trackedSite?.blockedReason ||
      (state?.task?.kind === "idle" &&
        /wait|block|unreach|no_reachable|route|bridge|isolated|disconnect|store_unreachable/i.test(
          reasonText
        ))
  );
  const waitingSites = sites.filter((site) => site.waiting === true);
  const blockedSites = sites.filter(
    (site) => typeof site.blockedReason === "string" && site.blockedReason.length > 0
  );
  return {
    waiting,
    waitingObserved: waiting,
    blocked,
    onBridge: view?.onBridge === true || rendered?.onBridge === true,
    activity: view?.activity ?? rendered?.activity ?? null,
    taskKind: state?.task?.kind ?? null,
    taskPhase: state?.task?.phase ?? null,
    taskReason: reasonText ? reasonText.slice(0, 200) : null,
    siteId: trackedSite?.id ?? tracked.siteId ?? null,
    siteWaiting: trackedSite?.waiting === true,
    siteBlockedReason: trackedSite?.blockedReason ?? null,
    siteActive: trackedSite?.active ?? null,
    siteProgress: round(trackedSite?.progress),
    siteWaitingCount: waitingSites.length,
    siteWaitingIds: waitingSites.map((site) => site.id),
    siteBlockedReasons: blockedSites.map((site) => ({
      id: site.id,
      reason: site.blockedReason,
    })),
    carried: summarizeCarried(core?.carried),
    rendered: rendered
      ? {
          x: round(rendered.x),
          y: round(rendered.y),
          z: round(rendered.z),
          visible: rendered.visible === true,
          moving: rendered.moving === true,
          waiting: rendered.waiting === true,
          onBridge: rendered.onBridge === true,
        }
      : null,
    view: view
      ? {
          x: round(view.x),
          z: round(view.z),
          moving: view.moving === true,
          waiting: view.waiting === true,
          onBridge: view.onBridge === true,
        }
      : null,
  };
}

/** Selected outcome/cargo counters for the tracked resident/site and loop. */
export function buildCreditSnapshot(sample, tracked = null) {
  if (!sample) return null;
  const ledger = sample.ledger ?? {};
  const production = sample.production ?? {};
  const stores = sample.stores ?? [];
  let storeCargoTotal = 0;
  let storeCommittedTotal = 0;
  let storeAvailableTotal = 0;
  for (const store of stores) {
    storeCargoTotal += totalRecord(store.cargo);
    storeCommittedTotal += totalRecord(store.committed);
    storeAvailableTotal += totalRecord(store.available);
  }
  const view = tracked
    ? sample.residents.find((resident) => resident.id === tracked.id) ?? null
    : null;
  const coreSite = tracked
    ? sample.sites?.find(
        (entry) =>
          entry.id === tracked.workSiteId ||
          entry.id === tracked.siteId ||
          entry.workerId === tracked.id
      ) ?? null
    : null;
  const productionFlat = {};
  for (const [item, value] of Object.entries(production)) {
    if (isFiniteNumber(value)) productionFlat[`production:${item}`] = round(value, 4);
  }
  return {
    deliveries: sample.deliveries ?? 0,
    cargoCarried: sample.cargo?.carried ?? 0,
    cargoWaiting: sample.cargo?.waiting ?? 0,
    cargoDelivered: sample.cargo?.delivered ?? 0,
    cargoSpoiled: sample.cargo?.spoiled ?? 0,
    ledgerProducedTotal: totalRecord(ledger.produced),
    ledgerDeliveredTotal: totalRecord(ledger.delivered),
    ledgerConsumedTotal: totalRecord(ledger.consumed),
    ledgerWithdrawnTotal: totalRecord(ledger.withdrawn),
    ledgerLostTotal: totalRecord(ledger.lost),
    produced: copyNumericRecord(ledger.produced),
    delivered: copyNumericRecord(ledger.delivered),
    withdrawn: copyNumericRecord(ledger.withdrawn),
    consumed: copyNumericRecord(ledger.consumed),
    lost: copyNumericRecord(ledger.lost),
    ...productionFlat,
    storeCargoTotal: round(storeCargoTotal, 4),
    storeCommittedTotal: round(storeCommittedTotal, 4),
    storeAvailableTotal: round(storeAvailableTotal, 4),
    trackedSiteCompleted: coreSite?.completed ?? 0,
    trackedSiteProgress: coreSite?.progressSeconds ?? 0,
    trackedCarriedTotal:
      view && isFiniteNumber(view.cargoAmount) ? round(view.cargoAmount) : 0,
  };
}

const CREDIT_SCALAR_KEYS = [
  "deliveries",
  "cargoCarried",
  "cargoWaiting",
  "cargoDelivered",
  "cargoSpoiled",
  "ledgerProducedTotal",
  "ledgerDeliveredTotal",
  "ledgerConsumedTotal",
  "ledgerWithdrawnTotal",
  "ledgerLostTotal",
  "storeCargoTotal",
  "storeCommittedTotal",
  "storeAvailableTotal",
  "trackedSiteCompleted",
  "trackedSiteProgress",
];

const ITEM_RECORD_KEYS = [
  "produced",
  "delivered",
  "withdrawn",
  "consumed",
  "lost",
];

export function diffCredit(before, after) {
  const deltas = {};
  for (const key of CREDIT_SCALAR_KEYS) {
    const a = isFiniteNumber(before?.[key]) ? before[key] : 0;
    const b = isFiniteNumber(after?.[key]) ? after[key] : 0;
    deltas[key] = round(b - a, 4);
  }
  for (const recordKey of ITEM_RECORD_KEYS) {
    const beforeRecord = before?.[recordKey] ?? {};
    const afterRecord = after?.[recordKey] ?? {};
    const keys = new Set([
      ...Object.keys(beforeRecord),
      ...Object.keys(afterRecord),
    ]);
    const deltaRecord = {};
    for (const key of keys) {
      const a = beforeRecord[key] ?? 0;
      const b = afterRecord[key] ?? 0;
      if (a !== b) deltaRecord[key] = round(b - a, 4);
    }
    deltas[recordKey] = deltaRecord;
  }
  const productionKeys = new Set(
    Object.keys(before ?? {})
      .filter((key) => key.startsWith("production:"))
      .concat(
        Object.keys(after ?? {}).filter((key) => key.startsWith("production:"))
      )
  );
  for (const key of productionKeys) {
    const a = before?.[key] ?? 0;
    const b = after?.[key] ?? 0;
    deltas[key] = round(b - a, 4);
  }
  return deltas;
}

/** Sums positive credit movement categories for disconnected checks. */
export function classifyCreditDeltas(deltas) {
  const delivered =
    Math.abs(deltas?.deliveries ?? 0) +
    Math.abs(deltas?.cargoDelivered ?? 0) +
    Math.abs(deltas?.ledgerDeliveredTotal ?? 0);
  const produced =
    Math.abs(deltas?.ledgerProducedTotal ?? 0) +
    Math.abs(deltas?.cargoDelivered ?? 0) +
    Math.abs(deltas?.deliveries ?? 0);
  const storeCredit = Math.abs(deltas?.storeCargoTotal ?? 0);
  const spoiled = Math.abs(deltas?.cargoSpoiled ?? 0);
  const waiting = deltas?.cargoWaiting ?? 0;
  const carried = deltas?.cargoCarried ?? 0;
  const siteCompleted = Math.abs(deltas?.trackedSiteCompleted ?? 0);
  const materialsWithdrawn = Math.abs(deltas?.withdrawn?.materials ?? 0);
  const materialsConsumed = Math.abs(deltas?.consumed?.materials ?? 0);
  const foodProduced = Math.abs(deltas?.produced?.food ?? 0);
  const normalDelta = round(delivered + produced + siteCompleted, 4);
  return {
    normalDelta,
    deliveredDelta: round(delivered, 4),
    producedDelta: round(produced, 4),
    storeDelta: round(storeCredit, 4),
    siteCompletedDelta: round(siteCompleted, 4),
    spoiledDelta: round(spoiled, 4),
    waitingDelta: round(waiting, 4),
    carriedDelta: round(carried, 4),
    materialsWithdrawnDelta: round(materialsWithdrawn, 4),
    materialsConsumedDelta: round(materialsConsumed, 4),
    foodProducedDelta: round(foodProduced, 4),
  };
}

/** Compact JSON-safe timeline row for one sampled village moment. */
export function timelineRow(sample, tracked) {
  if (!sample) return null;
  const worker = tracked ? trackedWorkerSnapshot(sample, tracked) : null;
  const credits = buildCreditSnapshot(sample, tracked);
  return {
    wallMs: sample.wallMs ?? null,
    simTime: sample.simTime,
    simSpeed: sample.simSpeed,
    tool: sample.tool,
    bridgeOpen: sample.bridgeOpen === true,
    bridges: sample.bridges.map((bridge) => ({
      id: bridge.id,
      open: bridge.open,
      cell: bridge.cells[0] ?? null,
    })),
    placementRevision: sample.place?.revision ?? null,
    appliedCompletionIds: sample.place?.appliedCompletionIds ?? [],
    bridge: bridgeDiagnostics(sample),
    worker: worker
      ? {
          id: worker.id,
          identityKey: worker.identityKey,
          activity: worker.view?.activity ?? null,
          waiting: worker.view?.waiting === true,
          onBridge: worker.view?.onBridge === true,
          workSiteId: worker.view?.workSiteId ?? null,
          workAction: worker.view?.workAction ?? null,
          workProgress: worker.view?.workProgress ?? null,
          cargoLabel: worker.view?.cargoLabel ?? null,
          cargoAmount: worker.view?.cargoAmount ?? null,
          position: worker.view
            ? { x: worker.view.x, z: worker.view.z }
            : null,
          rendered: worker.rendered
            ? {
                x: worker.rendered.x,
                y: worker.rendered.y,
                z: worker.rendered.z,
                moving: worker.rendered.moving,
                visible: worker.rendered.visible,
                onBridge: worker.rendered.onBridge,
                waiting: worker.rendered.waiting,
              }
            : null,
          task: worker.core?.task ?? null,
          travel: worker.core?.travel ?? null,
          nodeId: worker.core?.nodeId ?? null,
          hunger: worker.core?.hunger ?? null,
          carried: worker.core?.carried ?? {},
        }
      : null,
    workSites: sample.workSites,
    graph: sample.graph
      ? {
          bridgeOpen: sample.graph.bridgeOpen === true,
          connected: sample.graph.connected === true,
          nodes: sample.graph.nodes ?? null,
          edges: sample.graph.edges ?? null,
          summary: sample.graph.summary ?? null,
        }
      : null,
    storeStock: (sample.stores ?? []).map((store) => ({
      siteId: store.siteId ?? null,
      nodeId: store.nodeId ?? null,
      cargo: copyNumericRecord(store.cargo),
      committed: copyNumericRecord(store.committed),
      available: copyNumericRecord(store.available),
    })),
    credits,
  };
}

export const EVENT_CATEGORIES = Object.freeze({
  decision: Object.freeze([
    "task_assigned",
    "task_canceled",
    "task_completed",
    "resident_idle",
    "resident_hungry",
    "resident_seeking_food",
    "commitment_reserved",
    "commitment_released",
    "handoff_offered",
    "handoff_started",
  ]),
  travel: Object.freeze([
    "travel_started",
    "travel_arrived",
    "route_invalidated",
    "route_changed",
    "resident_relocated",
  ]),
  work: Object.freeze([
    "work_started",
    "work_completed",
    "cargo_produced",
    "bridge_repaired",
  ]),
  delivery: Object.freeze([
    "cargo_delivered",
    "commitment_fulfilled",
    "resident_ate",
    "handoff_completed",
  ]),
  settlement: Object.freeze([
    "graph_replaced",
    "site_removed",
    "store_removed",
  ]),
});

const CATEGORY_BY_KIND = (() => {
  const map = new Map();
  for (const [category, kinds] of Object.entries(EVENT_CATEGORIES)) {
    for (const kind of kinds) map.set(kind, category);
  }
  return map;
})();

export function categorizeEventKind(kind) {
  return CATEGORY_BY_KIND.get(kind) ?? "other";
}

/**
 * Separately counts decision, travel, work, delivery and settlement events in
 * a sim-time window, optionally restricted to one actor. Keeps decisions,
 * movement, productive labor and deliveries distinct.
 */
export function summarizeEventWindow(events, startSim, endSim, options = {}) {
  const list = Array.isArray(events) ? events : [];
  const {
    actorId = null,
    excludeActorId = null,
    includeStart = true,
    includeEnd = true,
    excludeIdleTrace = false,
  } = options;
  const start = isFiniteNumber(startSim) ? startSim : -Infinity;
  const end = isFiniteNumber(endSim) ? endSim : Infinity;
  const categories = {
    decision: 0,
    travel: 0,
    work: 0,
    delivery: 0,
    settlement: 0,
    other: 0,
  };
  const kinds = {};
  const selected = [];
  let excludedIdleEvents = 0;
  for (const event of list) {
    if (!event || typeof event !== "object") continue;
    const time = isFiniteNumber(event.time) ? event.time : null;
    if (time === null) continue;
    if (includeStart ? time < start - EPSILON : time <= start + EPSILON) continue;
    if (includeEnd ? time > end + EPSILON : time >= end - EPSILON) continue;
    if (actorId !== null && event.actorId !== actorId) continue;
    if (excludeActorId !== null && event.actorId === excludeActorId) continue;
    const kind = typeof event.kind === "string" ? event.kind : "unknown";
    if (
      excludeIdleTrace &&
      (kind === "resident_idle" || kind === "resident_hungry")
    ) {
      excludedIdleEvents += 1;
      continue;
    }
    const category = categorizeEventKind(kind);
    categories[category] = (categories[category] ?? 0) + 1;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    selected.push(event);
  }
  const countKind = (kind) => kinds[kind] ?? 0;
  const repairWorkCompleted = selected.filter(
    (event) =>
      event.kind === "work_completed" &&
      (String(event.siteId ?? "").startsWith("bridge:") ||
        String(event.edgeId ?? "").startsWith("edge:bridge:"))
  ).length;
  const produceWorkCompleted = selected.filter(
    (event) =>
      event.kind === "work_completed" &&
      !String(event.siteId ?? "").startsWith("bridge:") &&
      !String(event.edgeId ?? "").startsWith("edge:bridge:")
  ).length;
  return {
    startSim: round(start, 4),
    endSim: round(end, 4),
    eventCount: selected.length,
    excludedIdleEvents,
    categories,
    byKind: kinds,
    decisions: categories.decision,
    travel: categories.travel,
    work: categories.work,
    delivery: categories.delivery,
    settlement: categories.settlement,
    taskAssigned: countKind("task_assigned"),
    taskCanceled: countKind("task_canceled"),
    taskCompleted: countKind("task_completed"),
    residentIdle: countKind("resident_idle"),
    commitmentsReserved: countKind("commitment_reserved"),
    commitmentsFulfilled: countKind("commitment_fulfilled"),
    commitmentsReleased: countKind("commitment_released"),
    travelStarted: countKind("travel_started"),
    travelArrived: countKind("travel_arrived"),
    routeInvalidated: countKind("route_invalidated"),
    routeChanged: countKind("route_changed"),
    workStarted: countKind("work_started"),
    workCompleted: countKind("work_completed"),
    produceWorkCompleted,
    repairWorkCompleted,
    bridgesRepaired: countKind("bridge_repaired"),
    cargoDelivered: countKind("cargo_delivered"),
    residentsAte: countKind("resident_ate"),
    graphReplaced: countKind("graph_replaced"),
  };
}

/** Summarizes causal village core events linked to the tracked resident. */
export function summarizeVillageTrace(events, tracked) {
  const list = Array.isArray(events) ? events : [];
  if (!tracked) return null;
  const relevant = list.filter(
    (event) =>
      event &&
      (event.actorId === tracked.id ||
        (tracked.workSiteId &&
          event.siteId === tracked.workSiteId &&
          event.actorId === tracked.id))
  );
  const counts = {};
  for (const event of relevant) {
    const kind = typeof event.kind === "string" ? event.kind : "unknown";
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  const byId = new Map(list.map((event) => [event.id, event]));
  const chainFor = (event) => {
    const chain = [];
    let current = event;
    let guard = 0;
    while (current && guard < 48) {
      guard += 1;
      chain.push({
        id: current.id,
        kind: current.kind,
        time: round(current.time, 3),
        actorId: current.actorId ?? null,
        siteId: current.siteId ?? null,
        edgeId: current.edgeId ?? null,
        cargo: current.cargo ?? {},
        summary: clampText(current.summary, 200),
      });
      current = current.causeId ? byId.get(current.causeId) : null;
    }
    return chain.reverse();
  };
  const workEvents = relevant.filter((event) => event.kind === "work_completed");
  const taskCompleted = relevant.filter((event) => event.kind === "task_completed");
  const workTaskCompleted = taskCompleted.filter((event) =>
    /work task/i.test(event.summary ?? "")
  );
  const arrivals = relevant.filter((event) => event.kind === "travel_arrived");
  const travelsStarted = relevant.filter((event) => event.kind === "travel_started");
  const routeInvalidated = relevant.filter(
    (event) => event.kind === "route_invalidated" || event.kind === "route_changed"
  );
  const taskCanceled = relevant.filter((event) => event.kind === "task_canceled");
  const workStarted = relevant.filter((event) => event.kind === "work_started");
  const assignments = relevant.filter(
    (event) => event.kind === "task_assigned" || event.kind === "work_started"
  );
  const cargoDelivered = relevant.filter((event) => event.kind === "cargo_delivered");
  const creditEvents = relevant.filter((event) =>
    ["work_completed", "cargo_delivered"].includes(event.kind)
  );
  return {
    identity: {
      id: tracked.id,
      name: tracked.name,
      species: tracked.species,
      siteId: tracked.workSiteId ?? tracked.siteId ?? null,
      siteKind: tracked.siteKind ?? null,
      identityKey: tracked.identityKey,
    },
    eventCount: relevant.length,
    counts,
    assignments: assignments.length,
    travelsStarted: travelsStarted.length,
    arrivals: arrivals.length,
    workStarted: workStarted.length,
    workCompletions: workEvents.length,
    workCompletedEvents: workEvents.length,
    taskCompletedEvents: taskCompleted.length,
    workTaskCompletedEvents: workTaskCompleted.length,
    cargoProducedEvents: workEvents.filter(
      (event) =>
        Object.keys(event.cargo ?? {}).length > 0 &&
        !String(event.siteId ?? "").startsWith("bridge:")
    ).length,
    cargoDeliveredEvents: cargoDelivered.length,
    cargoCreditEvents: creditEvents.length,
    routeInvalidated: routeInvalidated.length,
    taskCanceled: taskCanceled.length,
    anyArrival: arrivals.length > 0,
    anyDeparture: travelsStarted.length > 0,
    causalChains: creditEvents.map((event) => ({
      eventId: event.id,
      kind: event.kind,
      time: round(event.time, 3),
      cargo: event.cargo ?? {},
      summary: clampText(event.summary, 200),
      chain: chainFor(event),
    })),
    events: relevant,
  };
}

/**
 * Repair-specific evidence: actor-attributed causal chain from assignment and
 * material pickup through travel, timed repair work, consumption and bridge
 * reopening. Reports measured decision/travel/work phases separately.
 */
export function summarizeRepairTrace(events, repairWorker, bridgeSiteId) {
  const list = Array.isArray(events) ? events : [];
  if (!repairWorker) return null;
  const siteId = bridgeSiteId ?? repairWorker.workSiteId ?? null;
  const byId = new Map(list.map((event) => [event.id, event]));
  const relevant = list.filter(
    (event) =>
      event &&
      event.actorId === repairWorker.id &&
      (event.siteId === siteId ||
        String(event.siteId ?? "").startsWith("bridge:") ||
        String(event.edgeId ?? "").includes("bridge:") ||
        event.kind === "task_assigned" ||
        event.kind === "travel_started" ||
        event.kind === "travel_arrived" ||
        event.kind === "commitment_reserved" ||
        event.kind === "commitment_fulfilled" ||
        event.kind === "work_started" ||
        event.kind === "work_completed" ||
        event.kind === "bridge_repaired" ||
        event.kind === "task_completed" ||
        event.kind === "task_canceled")
  );
  const repairCompleted =
    relevant.find(
      (event) =>
        event.kind === "bridge_repaired" &&
        (event.siteId === siteId || String(event.edgeId ?? "").includes("bridge:")) &&
        event.actorId === repairWorker.id
    ) ?? null;
  const chainFor = (event) => {
    const chain = [];
    let current = event;
    let guard = 0;
    while (current && guard < 64) {
      guard += 1;
      chain.push({
        id: current.id,
        kind: current.kind,
        time: round(current.time, 3),
        actorId: current.actorId ?? null,
        siteId: current.siteId ?? null,
        edgeId: current.edgeId ?? null,
        commitmentId: current.commitmentId ?? null,
        cargo: current.cargo ?? {},
        summary: clampText(current.summary, 200),
      });
      current = current.causeId ? byId.get(current.causeId) : null;
    }
    return chain.reverse();
  };
  const assignment =
    relevant.find(
      (event) =>
        event.kind === "task_assigned" &&
        (event.siteId === siteId || String(event.summary ?? "").includes(siteId ?? ""))
    ) ?? null;
  const reservation =
    relevant.find(
      (event) =>
        event.kind === "commitment_reserved" &&
        (event.cargo?.materials ?? 0) > 0
    ) ?? null;
  const pickup =
    relevant.find(
      (event) =>
        event.kind === "commitment_fulfilled" &&
        (event.cargo?.materials ?? 0) > 0
    ) ?? null;
  const workStarted =
    relevant.find(
      (event) =>
        event.kind === "work_started" &&
        (event.siteId === siteId || String(event.summary ?? "").includes("repair_edge"))
    ) ?? null;
  const workCompleted =
    relevant.find(
      (event) =>
        event.kind === "work_completed" &&
        (event.siteId === siteId || String(event.edgeId ?? "").includes("bridge:")) &&
        (event.cargo?.materials ?? 0) > 0
    ) ?? null;
  const taskCompleted =
    relevant.find(
      (event) =>
        event.kind === "task_completed" &&
        (event.siteId === siteId || /bridge_repaired/i.test(event.summary ?? ""))
    ) ?? null;
  const fullChain = repairCompleted ? chainFor(repairCompleted) : [];
  const assignmentIndex = assignment
    ? fullChain.findIndex(
        (entry) =>
          entry.id === assignment.id ||
          (entry.kind === "task_assigned" &&
            entry.siteId === siteId &&
            Math.abs((entry.time ?? 0) - (assignment.time ?? 0)) <= EPSILON)
      )
    : -1;
  const chain = assignmentIndex >= 0 ? fullChain.slice(assignmentIndex) : fullChain;
  const chainKinds = chain.map((entry) => entry.kind);
  const listIndexById = new Map(
    list.map((event, index) => [event?.id, index])
  );
  const assignmentListIndex = assignment
    ? listIndexById.get(assignment.id) ?? -1
    : -1;
  const repairedListIndex = repairCompleted
    ? listIndexById.get(repairCompleted.id) ?? list.length
    : list.length;
  const segmentEvents = relevant.filter((event) => {
    const index = listIndexById.get(event.id) ?? -1;
    if (index >= assignmentListIndex && index <= repairedListIndex) return true;
    return (
      event.kind === "task_completed" &&
      event.siteId === siteId &&
      repairCompleted?.time !== undefined &&
      Math.abs((event.time ?? 0) - repairCompleted.time) <= EPSILON &&
      index > repairedListIndex
    );
  });
  const countKind = (kind) =>
    segmentEvents.filter((event) => event.kind === kind).length;
  return {
    identity: {
      id: repairWorker.id,
      name: repairWorker.name,
      species: repairWorker.species,
      siteId,
      siteKind: "bridge",
      identityKey: repairWorker.identityKey,
    },
    eventCount: relevant.length,
    segmentEventCount: segmentEvents.length,
    assignments: countKind("task_assigned"),
    cancellations: countKind("task_canceled"),
    travelsStarted: countKind("travel_started"),
    arrivals: countKind("travel_arrived"),
    commitmentsReserved: countKind("commitment_reserved"),
    commitmentsFulfilled: countKind("commitment_fulfilled"),
    workStartedEvents: countKind("work_started"),
    workCompletedEvents: countKind("work_completed"),
    bridgeRepairedEvents: countKind("bridge_repaired"),
    taskCompletedEvents: countKind("task_completed"),
    repairedByResident: Boolean(
      repairCompleted && repairCompleted.actorId === repairWorker.id && repairCompleted.actorId !== "player"
    ),
    repairSiteId: siteId,
    assignmentAtSim: round(assignment?.time, 3),
    reservationAtSim: round(reservation?.time, 3),
    pickupAtSim: round(pickup?.time, 3),
    workStartedAtSim: round(workStarted?.time, 3),
    workCompletedAtSim: round(workCompleted?.time, 3),
    repairedAtSim: round(repairCompleted?.time, 3),
    workStartedTime: round(workStarted?.time, 3),
    workCompletedTime: round(workCompleted?.time, 3),
    repairWorkSeconds:
      repairCompleted?.time !== undefined && workStarted?.time !== undefined
        ? round(repairCompleted.time - workStarted.time)
        : null,
    pickupMaterials: round(pickup?.cargo?.materials ?? 0),
    consumedMaterials: round(workCompleted?.cargo?.materials ?? 0),
    chainKinds,
    causalChain: chain,
    repairSegmentKinds: chainKinds,
    repairSegmentChain: chain,
    segmentEvents,
    repairCompletedEvent: repairCompleted,
    events: relevant,
    travels: segmentEvents.filter(
      (event) => event.kind === "travel_started" || event.kind === "travel_arrived"
    ),
  };
}

/** Resolves the rendered resident subject from visibility evidence. */
export function selectTrackedVisibility(visibilitySubjects, tracked) {
  const subjects = Array.isArray(visibilitySubjects) ? visibilitySubjects : [];
  if (!tracked) return { subject: null, allMatches: [] };
  const allMatches = subjects.filter(
    (subject) =>
      subject?.identity?.simAgentId === tracked.id ||
      subject?.identity?.key === `resident:${tracked.id}` ||
      subject?.id === `resident:${tracked.id}`
  );
  const sorted = [...allMatches].sort((left, right) => {
    const lv = left?.visibility === "clear" ? 0 : 1;
    const rv = right?.visibility === "clear" ? 0 : 1;
    return lv - rv;
  });
  return { subject: sorted[0] ?? null, allMatches };
}

/**
 * Strict validation of the fresh-village integrated proof report:
 * automated checks cover public map edits, damage vs demolition, autonomous
 * costed repair actor attribution, separate decision/travel/work/delivery
 * evidence, unrelated edit persistence across isolated reload and paired
 * same-seed control; human readability is explicitly left unknown.
 */
export function validateVillageProofReport(report, options = {}) {
  const failures = [];
  const gaps = [];
  if (!report || typeof report !== "object") {
    return { ok: false, failures: ["missing report"], gaps };
  }
  if (report.kind !== VILLAGE_PROOF_KIND) {
    failures.push(`unexpected report kind ${report.kind ?? "missing"}`);
  }
  if (report.version !== VILLAGE_PROOF_VERSION) {
    failures.push(`unexpected report version ${report.version ?? "missing"}`);
  }
  const fixture = report.fixture;
  if (!fixture || !isFiniteNumber(fixture.seed) || fixture.seed <= 0) {
    failures.push("missing fixture seed");
  }
  const setup = report.setup;
  if (!setup) {
    failures.push("missing setup evidence");
  } else {
    if (setup.mode !== "village") failures.push("setup mode was not village");
    if (setup.seed !== fixture?.seed) failures.push("setup seed did not match fixture seed");
    if (setup.preset !== fixture?.preset) failures.push("setup preset did not match fixture preset");
    if (setup.simSpeed !== 0) failures.push("fresh setup was not paused at t=0");
    if (!(Math.abs(setup.elapsedSeconds ?? 99) <= 0.251)) {
      failures.push("fresh setup did not start near t=0");
    }
    if (setup.baselineMatchesFixture?.ok !== true) {
      failures.push("fresh world did not match the expected baseline fixture counts/heights");
    }
    if (setup.initialStorage?.legacyUntouched !== true) {
      failures.push("legacy storage sentinels were modified before setup completed");
    }
    if (setup.initialHudHiddenVerified !== true) {
      failures.push("HUD-hidden verification failed at setup");
    }
  }
  const isolated = report.isolation;
  if (!isolated) {
    failures.push("missing storage-isolation evidence");
  } else {
    const expectedStorageKey = villageStorageKeyForLayout(
      report.fixture?.layout ?? report.fixture?.preset
    );
    if (isolated.storageKey !== expectedStorageKey) {
      failures.push(
        `isolated save used ${String(isolated.storageKey)} instead of layout key ${expectedStorageKey}`
      );
    }
    if (isolated.legacyKeys?.includes(expectedStorageKey)) {
      failures.push("village key overlapped legacy keys");
    }
    if (isolated.legacyUntouchedThroughout !== true) {
      failures.push("legacy village storage keys were not preserved untouched");
    }
  }

  const baselineTracked = report.trackedWorker;
  if (
    !baselineTracked ||
    typeof baselineTracked.id !== "string" ||
    !baselineTracked.id ||
    baselineTracked.identityKey !== `resident:${baselineTracked.id}`
  ) {
    failures.push("missing tracked ordinary worker identity");
  }
  const damageEdit = report.mapEdits?.damage;
  let damageOk = Boolean(damageEdit);
  if (!damageEdit) {
    failures.push("missing public damage map edit");
    damageOk = false;
  } else {
    if (damageEdit.method !== "public-ui-canvas-pointer") {
      failures.push("damage edit was not performed through the public canvas pointer UI");
    }
    if (damageEdit.tool !== "crossing") failures.push("damage edit did not use the Crossing tool");
    if (damageEdit.action !== "right-click") {
      failures.push("damage edit was not a plain right-click");
    }
    if (Array.isArray(damageEdit.modifiers) && damageEdit.modifiers.includes("Shift")) {
      failures.push("damage edit unexpectedly used Shift");
    }
    if (damageEdit.changed !== true) failures.push("damage edit did not change the crossing");
    const before = damageEdit.before ?? {};
    const after = damageEdit.after ?? {};
    if (!(before.bridgeOpen === true && before.placeHeightAtBridge === 1)) {
      failures.push("crossing was not open with height 1 before damage");
    }
    if (
      after.bridgeOpen === true ||
      after.graphBridgeOpen === true ||
      after.coreBridgeEdgePassable === true
    ) {
      failures.push("crossing stayed open/passable after damage");
    }
    if (after.placeHeightAtBridge !== 0) {
      failures.push("crossing cell height was not cleared to 0 after damage");
    }
    if (
      !before.placementId ||
      after.placementId !== before.placementId
    ) {
      failures.push("damage changed crossing placement identity");
    }
    if (
      before.placementStatus !== "open" ||
      after.placementStatus !== "damaged"
    ) {
      failures.push("damage did not transition the placement from open to damaged");
    }
    if (
      !(isFiniteNumber(before.environmentRevision) &&
        isFiniteNumber(after.environmentRevision) &&
        after.environmentRevision > before.environmentRevision)
    ) {
      failures.push("damage did not advance the environment revision");
    }
    if (after.repairSitePresent !== true) {
      failures.push("damage did not retain a repairable crossing site");
    }
    if (after.coreBridgeEdgePresent !== true || after.coreBridgeEdgePassable !== false) {
      failures.push("damage did not keep the bridge edge present and impassable");
    }
    if (damageEdit.storage?.villageSave?.v !== 2) {
      failures.push("damage edit was not persisted as a v2 authoritative place save");
    }
    if (damageEdit.storage?.villageSave?.editTypes?.at(-1) !== "damageBridge") {
      failures.push("damage edit was not persisted as an isolated damageBridge record");
    }
    if (damageEdit.storage?.legacyUntouched !== true) {
      failures.push("damage edit modified legacy village storage keys");
    }
  }

  const baseline = report.phases?.baseline;
  if (!baseline) {
    failures.push("missing baseline phase evidence");
  } else {
    if (baseline.workObserved !== true) {
      failures.push("no ordinary resident work was observed before the damage edit");
    }
    if (!(baseline.endSim > baseline.startSim)) {
      failures.push("baseline window was not positive");
    }
    const events = baseline.events;
    if (!events || !(events.decisions > 0) || !(events.travel > 0)) {
      failures.push("baseline lacked separately measured decision/travel events");
    }
    const immediateResponseObserved =
      (baseline.damageResponse?.canceledTaskCount ?? 0) > 0 ||
      (baseline.damageResponse?.siteWaitingCount ?? 0) > 0 ||
      (baseline.damageResponse?.routeChangedCount ?? 0) > 0 ||
      (baseline.damageResponse?.routeInvalidatedCount ?? 0) > 0 ||
      (baseline.damageResponse?.events?.routeChanged ?? 0) > 0 ||
      (baseline.damageResponse?.events?.routeInvalidated ?? 0) > 0;
    const alternatePathExplicit =
      baseline.damageResponse?.alternatePathAvailable === true &&
      damageEdit?.after?.connected === true;
    if (!immediateResponseObserved && !alternatePathExplicit) {
      failures.push(
        "no resident cancellation, waiting or route adaptation response was observed on damage and no alternate path was explicitly reported"
      );
    }
  }

  const damageRepair = report.phases?.damageRepair;
  if (!damageRepair) {
    failures.push("missing damage/repair phase evidence");
  } else {
    if (!(damageRepair.durationSeconds > 0)) {
      failures.push("damage-to-repair window was not positive");
    }
    const repairWorker = damageRepair.repairWorker;
    if (
      !repairWorker ||
      typeof repairWorker.id !== "string" ||
      !repairWorker.id ||
      repairWorker.identityKey !== `resident:${repairWorker.id}` ||
      repairWorker.siteKind !== "bridge"
    ) {
      failures.push("missing repair resident identity linkage");
    }
    const trace = damageRepair.repairTrace;
    if (!trace) {
      failures.push("missing repair causal trace");
    } else {
      if (trace.repairedByResident !== true) {
        failures.push("bridge repair was not completed by an actual resident actor");
      }
      if (!trace.causalChain || trace.causalChain.length === 0) {
        failures.push("repair trace lacks causal chain");
      }
      const kinds = new Set(trace.chainKinds ?? []);
      if (!kinds.has("work_completed") || !kinds.has("bridge_repaired")) {
        failures.push("repair causal chain lacks work_completed -> bridge_repaired");
      }
      if (!kinds.has("travel_arrived") || (trace.travelsStarted ?? 0) === 0) {
        failures.push("repair trace lacks resident travel");
      }
      if (!kinds.has("commitment_fulfilled") && trace.pickupMaterials !== 1) {
        failures.push("repair trace lacks material pickup");
      }
      if (!(trace.workStartedEvents > 0) || !(trace.workCompletedEvents > 0)) {
        failures.push("repair trace lacks timed work start/completion");
      }
      if (!(trace.repairWorkSeconds >= 5.95)) {
        failures.push(
          `repair work was shorter than the 6s work rule (${trace.repairWorkSeconds ?? "missing"}s)`
        );
      }
    }
    const materials = damageRepair.materials;
    if (!materials) {
      failures.push("missing repair materials evidence");
    } else {
      if (!(materials.withdrawnDeltaMaterials === 1) ||
          !(materials.consumedDeltaMaterials === 1)) {
        failures.push("repair did not withdraw and consume exactly 1 materials");
      }
      if (!(materials.storeMaterialsBefore === 2 && materials.storeMaterialsAfter === 1)) {
        failures.push("store materials stock did not decrease 2 -> 1");
      }
    }
    const metrics = damageRepair.metrics;
    if (!metrics) {
      failures.push("missing separate decision/travel/work/delivery metrics");
    } else {
      for (const key of ["decisions", "travel", "work", "delivery"]) {
        if (typeof metrics[key] !== "number") {
          failures.push(`missing ${key} metric in damage/repair phase`);
        }
      }
      if (!(metrics.decisions > 0) || !(metrics.travel > 0) || !(metrics.work > 0)) {
        failures.push("damage/repair metrics lacked decisions, travel or work");
      }
    }
    const after = damageRepair.after ?? {};
    if (after.bridgeOpen !== true || after.graphBridgeOpen !== true || after.connected !== true) {
      failures.push("crossing was not open/connected after autonomous repair");
    }
    if (after.coreBridgeEdgePresent !== true || after.coreBridgeEdgePassable !== true) {
      failures.push("bridge edge was not restored passable after repair");
    }
    if (after.repairSitePresent !== true || after.bridgeSiteCompleted < 1) {
      failures.push("repair site did not record completion");
    }
    if (after.placementStatus !== "open") {
      failures.push("repair did not open the authoritative placement");
    }
    if (
      !(isFiniteNumber(after.environmentRevision) &&
        isFiniteNumber(damageEdit?.after?.environmentRevision) &&
        after.environmentRevision > damageEdit.after.environmentRevision)
    ) {
      failures.push("repair did not advance the environment revision");
    }
    if (
      !Array.isArray(after.appliedCompletionIds) ||
      !after.appliedCompletionIds.some(
        (id) => typeof id === "string" && id.startsWith("completion:")
      )
    ) {
      failures.push("repair completion was not applied to the place and acknowledged");
    }
    if ((after.pendingCompletionIds?.length ?? 0) !== 0) {
      failures.push("repair left pending completions after acknowledgement");
    }
    if (after.placeHeightAtBridge !== 1) {
      failures.push("editable crossing height was not realized back to 1 after repair");
    }
  }

  const resumed = report.phases?.resumed;
  if (!resumed) {
    failures.push("missing post-repair resumed-work phase");
  } else {
    if (resumed.workObserved !== true) {
      failures.push("no ordinary work resumed/adapted after repair");
    }
    if (resumed.deliveryObserved !== true) {
      failures.push("no ordinary delivery was observed after repair");
    }
    const metrics = resumed.metrics;
    if (
      !metrics ||
      !(metrics.work > 0) ||
      !(metrics.delivery > 0)
    ) {
      failures.push("resumed phase lacked separate work/delivery metrics");
    }
    if (!(resumed.endSim > resumed.startSim)) {
      failures.push("resumed phase window was not positive");
    }
  }

  const unrelated = report.mapEdits?.unrelatedPlace;
  const unrelatedKind = "cottage";
  const matchesTypedStructure = (placement, kind, cell, requireApproach = true) => {
    if (!placement || typeof placement !== "object") return false;
    if (placement.kind !== kind) return false;
    if (
      placement.id !==
      `${kind}:${cell?.x},${cell?.z}`
    ) {
      return false;
    }
    if (
      !Array.isArray(placement.cells) ||
      !placement.cells.some(
        (entry) =>
          entry &&
          Number.isInteger(entry.x) &&
          Number.isInteger(entry.z) &&
          entry.x === cell?.x &&
          entry.z === cell?.z
      )
    ) {
      return false;
    }
    if (requireApproach) {
      if (
        !placement.approach ||
        !Number.isInteger(placement.approach.x) ||
        !Number.isInteger(placement.approach.z)
      ) {
        return false;
      }
      if (!isFiniteNumber(placement.facing)) return false;
    }
    return true;
  };
  const unrelatedCell = normalizeCell(unrelated?.cell);
  if (!unrelated) {
    failures.push("missing unrelated public typed land edit");
  } else {
    if (unrelated.method !== "public-ui-canvas-pointer") {
      failures.push("unrelated edit was not performed through the public canvas pointer UI");
    }
    if (unrelated.tool !== unrelatedKind) {
      failures.push("unrelated edit did not use the public Cottage tool");
    }
    if (unrelated.structureKind !== unrelatedKind) {
      failures.push("unrelated edit did not record the explicit typed Cottage placement kind");
    }
    if (unrelated.action !== "left-click") {
      failures.push("unrelated edit was not a public left-click placement");
    }
    if (unrelated.changed !== true) failures.push("unrelated placement did not change its cell");
    if (
      !(unrelated.beforePlaceHeight === 0 && unrelated.afterPlaceHeight === 0)
    ) {
      failures.push(
        "unrelated Cottage placement unexpectedly changed cell height (expected 0 -> 0)"
      );
    }
    if (unrelated.beforePlacement !== null) {
      failures.push("unrelated placement was not added to an empty cell");
    }
    if (
      !unrelatedCell ||
      !matchesTypedStructure(unrelated.afterPlacement, unrelatedKind, unrelatedCell)
    ) {
      failures.push(
        "unrelated edit did not create a typed Cottage placement with approach/facing at its cell"
      );
    }
    if (unrelated.bridgeStillOpen !== true || unrelated.connectedAfter !== true) {
      failures.push("unrelated edit disturbed crossing access");
    }
    if (unrelated.repairSitePreserved !== true) {
      failures.push("unrelated edit lost the repaired crossing site");
    }
    if (unrelated.storage?.villageSave?.v !== 2) {
      failures.push("unrelated placement was not persisted as a v2 authoritative place save");
    }
    if (unrelated.storage?.villageSave?.editTypes?.at(-1) !== "placeStructure") {
      failures.push(
        "unrelated placement was not persisted as an isolated placeStructure record"
      );
    }
    const savedEdits = Array.isArray(
      unrelated.storage?.villageSave?.edits
    )
      ? unrelated.storage.villageSave.edits
      : [];
    const savedTypedEdit = savedEdits.at(-1) ?? null;
    if (savedTypedEdit?.type !== "placeStructure") {
      failures.push(
        "unrelated placement was not persisted as an authoritative placeStructure edit record"
      );
    } else if (
      !unrelatedCell ||
      !matchesTypedStructure(
        savedTypedEdit.placement,
        unrelatedKind,
        unrelatedCell
      )
    ) {
      failures.push(
        "persisted placeStructure edit record did not match the typed Cottage placement and cell"
      );
    }
    const savedPlacePlacements = Array.isArray(
      unrelated.storage?.villageSave?.placements
    )
      ? unrelated.storage.villageSave.placements
      : [];
    if (
      !unrelatedCell ||
      !savedPlacePlacements.some((placement) =>
        matchesTypedStructure(placement, unrelatedKind, unrelatedCell)
      )
    ) {
      failures.push(
        "authoritative v2 place snapshot did not contain the typed Cottage placement"
      );
    }
    if (unrelated.typedEditPersisted !== true) {
      failures.push("unrelated edit did not report persisted typed edit evidence");
    }
    if (unrelated.storagePersisted !== true) {
      failures.push("unrelated placement did not report persisted storage evidence");
    }
    if (unrelated.storage?.legacyUntouched !== true) {
      failures.push("unrelated edit modified legacy village storage keys");
    }
    if (
      unrelated.cell &&
      damageEdit?.target &&
      unrelated.cell.x === damageEdit.target.x &&
      unrelated.cell.z === damageEdit.target.z
    ) {
      failures.push("unrelated edit targeted the crossing cell");
    }
  }

  const reload = report.phases?.reload;
  if (!reload) {
    failures.push("missing isolated reload evidence");
  } else {
    if (reload.performed !== true) failures.push("intentional reload was not performed");
    if (reload.crossingPreserved !== true) {
      failures.push("reload did not preserve the repaired crossing");
    }
    if (reload.repairPreserved !== true) {
      failures.push("reload lost repaired crossing site state");
    }
    if (reload.unrelatedEditPreserved !== true) {
      failures.push("reload did not preserve the unrelated placement edit");
    }
    if (
      !unrelatedCell ||
      !matchesTypedStructure(
        reload.unrelatedPlacement,
        unrelatedKind,
        unrelatedCell
      )
    ) {
      failures.push(
        "reload did not preserve the typed Cottage placement with approach/facing"
      );
    }
    if (reload.unrelatedPlacementEqual !== true) {
      failures.push("reload changed the unrelated typed placement snapshot");
    }
    if (reload.storageRoundTripEqual !== true) {
      failures.push("reload did not preserve an identical persisted save snapshot");
    }
    if (reload.isolatedSaveUsed !== true) {
      failures.push(
        "reload did not restore from the isolated village save" +
          (reload.saveEditLogWipedOnReload
            ? " (runtime restore wiped the recorded edit log on reload)"
            : "")
      );
    }
    if (reload.legacyUntouched !== true) {
      failures.push("reload modified legacy village storage keys");
    }
    const equal = reload.stateEqual ?? {};
    for (const key of [
      "simTime",
      "tick",
      "graph",
      "place",
      "ledger",
      "stores",
      "residents",
      "workSites",
      "production",
      "deliveries",
    ]) {
      if (equal[key] !== true) {
        failures.push(`reload state mismatch: ${key}`);
      }
    }
    if (reload.savedEditTypes?.join(",") !== "damageBridge,placeStructure") {
      failures.push(
        `isolated save edit types were [${(reload.savedEditTypes ?? []).join(",")}] not [damageBridge,placeStructure]`
      );
    }
    if (
      !unrelatedCell ||
      !matchesTypedStructure(
        reload.savedPlaceStructure,
        unrelatedKind,
        unrelatedCell
      )
    ) {
      failures.push(
        "isolated reload save lacked the persisted typed Cottage placeStructure record"
      );
    }
    if (!isFiniteNumber(reload.savedPlaceRevision)) {
      failures.push("isolated reload save lacked the authoritative place revision");
    }
    if (
      !Array.isArray(reload.savedAppliedCompletionIds) ||
      !reload.savedAppliedCompletionIds.some(
        (id) => typeof id === "string" && id.startsWith("completion:")
      )
    ) {
      failures.push("isolated reload save lacked applied completion ids");
    }
    const continued = reload.continued;
    if (!continued || continued.recoveredWorkAfterReload !== true) {
      failures.push("no ordinary work/delivery continued after reload");
    }
    if (!continued || continued.bridgeStillOpen !== true) {
      failures.push("crossing did not stay open after reload continuation");
    }
  }

  const demolition = report.demolition;
  if (!demolition || demolition.performed !== true) {
    failures.push("missing public demolition branch evidence");
  } else {
    const edit = demolition.edit;
    if (!edit || edit.method !== "public-ui-canvas-pointer") {
      failures.push("demolition edit was not performed through the public canvas pointer UI");
    } else {
      if (edit.tool !== "crossing") failures.push("demolition edit did not use the Crossing tool");
      if (!Array.isArray(edit.modifiers) || !edit.modifiers.includes("Shift")) {
        failures.push("demolition edit was not Shift+right-click");
      }
      if (edit.action !== "shift-right-click") {
        failures.push("demolition edit action was not shift-right-click");
      }
      if (edit.changed !== true) failures.push("demolition edit did not change the crossing");
      const after = edit.after ?? {};
      if (after.bridgeOpen === true || after.graphBridgeOpen === true) {
        failures.push("demolished crossing stayed open");
      }
      if (after.repairSitePresent !== false) {
        failures.push(
          `demolition did not remove the repair site (returned ${after.repairSitePresent})`
        );
      }
      if (after.coreBridgeEdgePresent !== false) {
        failures.push("demolition left the bridge edge in the graph");
      }
      if (after.placeHeightAtBridge !== 0) {
        failures.push("demolition did not clear crossing cell height");
      }
      if (edit.storage?.villageSave?.v !== 2) {
        failures.push("demolition was not persisted as a v2 authoritative place save");
      }
      if (edit.storage?.villageSave?.editTypes?.at(-1) !== "demolishBridge") {
        failures.push("demolition was not persisted as an isolated demolishBridge record");
      }
      if (edit.storage?.legacyUntouched !== true) {
        failures.push("demolition modified legacy village storage keys");
      }
    }
    if (demolition.distinctFromDamage !== true) {
      failures.push("damage vs demolition distinction was not established");
    }
    const window = demolition.window;
    if (!window) {
      failures.push("missing demolition observation window");
    } else {
      if (!(window.durationSeconds > 0)) {
        failures.push("demolition window was not positive");
      }
      if (window.bridgeRepairedEvents !== 0) {
        failures.push("demolished crossing unexpectedly reported a repair event");
      }
      if (window.repairWorkStartedEvents !== 0) {
        failures.push("demolition branch showed repair work starting");
      }
      if (window.repairSiteSeenDuringWindow !== false) {
        failures.push("demolition branch observed a repair site during the window");
      }
      if (window.targetProjectSiteSeenDuringWindow !== false) {
        failures.push(
          "demolition branch retained or created a project site for the demolished crossing"
        );
      }
      if (window.targetSiteActivityEvents !== 0) {
        failures.push(
          "demolition branch showed work or project activity on the removed crossing"
        );
      }
      if (window.targetMaterialEventCount !== 0) {
        failures.push(
          "demolition branch consumed/withdrew repair materials for the demolished crossing"
        );
      } else if (
        (window.materialsWithdrawnDelta !== 0 ||
          window.materialsConsumedDelta !== 0) &&
        !(window.nonTargetProjectMaterialEvents > 0)
      ) {
        failures.push(
          "demolition branch consumed/withdrew repair materials or unattributed materials"
        );
      }
      if (window.bridgeOpenAtEnd === true) {
        failures.push("demolition branch crossing reopened");
      }
      if (!(window.workEvents > 0) && !(window.deliveryEvents > 0)) {
        failures.push("demolition branch showed no reachable-side work/delivery adaptation");
      }
    }
    if (demolition.reload?.crossingRemainsClosed !== true ||
        demolition.reload?.repairSiteRemainsAbsent !== true ||
        demolition.reload?.targetProjectSiteRemainsAbsent !== true ||
        demolition.reload?.legacyUntouched !== true) {
      failures.push("demolition reload did not preserve permanent removal");
    }
    if (demolition.reload?.savedEditTypes?.join(",") !== "demolishBridge") {
      failures.push(
        "demolition save did not contain the demolish record" +
          (demolition.reload?.saveEditLogWipedOnReload
            ? " (runtime restore wiped the recorded edit log on reload)"
            : "")
      );
    }
  }

  const captures = Array.isArray(report.captures) ? report.captures : [];
  const requiredCaptureIds = options.requiredCaptureIds ?? [
    "bridge-open",
    "normal-work",
    "bridge-damaged",
    "repair-travel",
    "repair-work",
    "bridge-repaired",
    "resumed-work",
    "unrelated-edit",
    "reloaded",
    "reloaded-resumed",
  ];
  const validateCapture = (capture, id) => {
    if (!capture) {
      failures.push(`missing capture ${id}`);
      return;
    }
    if (!capture.screenshot?.exists || !(capture.screenshot?.bytes > 0)) {
      failures.push(`${id}: missing screenshot`);
    }
    if (!capture.screenshot?.pngSignatureOk) {
      failures.push(`${id}: screenshot is not a PNG`);
    }
    if (!capture.screenshot?.hudHiddenVerified) {
      failures.push(`${id}: HUD-hidden verification failed`);
    }
    if (capture.subject?.id || capture.trackedVisibility?.workerId) {
      const trackedVisibility = capture.trackedVisibility?.subject ?? null;
      if (!trackedVisibility) {
        failures.push(`${id}: subject has no visibility evidence`);
      } else if (trackedVisibility.visibility !== "clear") {
        failures.push(
          `${id}: subject visibility is ${trackedVisibility.visibility}` +
            (trackedVisibility.reason ? ` (${trackedVisibility.reason})` : "")
        );
        gaps.push(
          `${id}: subject not clear (${trackedVisibility.visibility}: ${
            trackedVisibility.reason ?? "unknown"
          })`
        );
      }
    }
  };
  if (captures.length === 0) failures.push("no captures recorded");
  for (const id of requiredCaptureIds) {
    validateCapture(captures.find((entry) => entry.id === id), id);
  }
  const subjectRequiredCaptures = options.subjectRequiredCaptures ?? [
    "normal-work",
    "repair-travel",
    "repair-work",
    "resumed-work",
    "reloaded-resumed",
  ];
  for (const id of subjectRequiredCaptures) {
    const capture = captures.find((entry) => entry.id === id);
    if (capture && !(capture.subject?.id || capture.trackedVisibility?.workerId)) {
      failures.push(`${id}: capture did not identify a subject resident`);
    }
  }
  const demolitionCaptures = Array.isArray(demolition?.captures)
    ? demolition.captures
    : [];
  const requiredDemolitionCaptureIds = options.requiredDemolitionCaptureIds ?? [
    "demolition-removed",
    "demolition-reloaded",
  ];
  for (const id of requiredDemolitionCaptureIds) {
    validateCapture(demolitionCaptures.find((entry) => entry.id === id), id);
  }
  const controlCapture =
    report.pairedControl?.performed && report.pairedControl.capture
      ? report.pairedControl.capture
      : null;
  if (report.pairedControl?.performed) {
    if (!controlCapture) {
      failures.push("paired control lacked HUD-hidden reference capture");
    } else {
      validateCapture(controlCapture, controlCapture.id ?? "control-normal-work");
    }
  }

  if (Array.isArray(report.pageErrors) && report.pageErrors.length > 0) {
    failures.push(...report.pageErrors.map((error) => `page error: ${error}`));
  }
  if (Array.isArray(report.consoleErrors) && report.consoleErrors.length > 0) {
    failures.push(...report.consoleErrors.map((error) => `console error: ${error}`));
  }

  if (report.pairedControl?.performed) {
    const control = report.pairedControl;
    if (control.fixtureSeed !== report.fixture?.seed && control.seed !== report.fixture?.seed) {
      failures.push("paired control did not use the same fixture seed");
    }
    if (control.clock !== "1x-live") {
      failures.push("paired control did not use the same live 1x clock");
    }
    if (control.characterization?.sameSeedAndLiveClock !== true) {
      failures.push("paired control did not verify same-seed live clock");
    }
    for (const windowName of ["baseline", "repairResponse", "resumed", "afterEdit"]) {
      const window = control.windows?.[windowName];
      if (!window || !window.treatment || !window.control) {
        failures.push(`paired control missing ${windowName} window`);
        continue;
      }
      for (const side of ["treatment", "control"]) {
        const events = window[side].events;
        if (!events) continue;
        for (const key of ["decisions", "travel", "work", "delivery"]) {
          if (typeof events[key] !== "number") {
            failures.push(`paired control ${windowName} ${side} missing ${key}`);
          }
        }
      }
    }
  }
  const metricFailures = (metric, label) => {
    if (!metric || typeof metric !== "object") {
      failures.push(`missing metric ${label}`);
      return;
    }
    if (!(metric.value === null || isFiniteNumber(metric.value))) {
      failures.push(
        `metric ${label} must be a finite number or null (got ${String(metric.value)})`
      );
    }
    if (metric.value === null && !metric.unavailableReason) {
      failures.push(`metric ${label} is null without an unavailableReason`);
    }
    if (typeof metric.unit !== "string" || metric.unit.length === 0) {
      failures.push(`metric ${label} missing unit`);
    }
  };
  const validateDifference = (value, label) => {
    if (!value || typeof value !== "object") {
      failures.push(`missing difference metric ${label}`);
      return;
    }
    if (!(value.value === null || isFiniteNumber(value.value))) {
      failures.push(`difference metric ${label} has non-finite value`);
    }
    if (value.value === null && !value.unavailableReason) {
      failures.push(`difference metric ${label} is null without a reason`);
    }
  };
  const validateSiteGroup = (group, label) => {
    if (!group || typeof group !== "object") {
      failures.push(`missing site activity group ${label}`);
      return;
    }
    metricFailures(group.total, `${label}.total`);
    if (!Array.isArray(group.sites)) {
      failures.push(`site activity ${label} missing sites array`);
      return;
    }
    let shareTotal = 0;
    for (const site of group.sites) {
      if (!site || typeof site.siteId !== "string") {
        failures.push(`site activity ${label} has unnamed site`);
        continue;
      }
      metricFailures(site.count, `${label}.${site.siteId}.count`);
      metricFailures(site.share, `${label}.${site.siteId}.share`);
      if (
        isFiniteNumber(site.share?.denominator) &&
        site.share.denominator === 0 &&
        site.share.value !== null
      ) {
        failures.push(
          `site activity ${label}.${site.siteId} reported a share with zero denominator`
        );
      }
      if (isFiniteNumber(site.count?.value)) shareTotal += site.count.value;
    }
    if (isFiniteNumber(group.total?.value)) {
      const tolerance = 1e-4 + group.total.value * 1e-4;
      if (Math.abs(shareTotal - group.total.value) > tolerance) {
        failures.push(
          `site activity ${label} counts (${shareTotal}) did not sum to total (${group.total.value})`
        );
      }
      if (group.total.value === 0 && group.sites.length > 0) {
        failures.push(`site activity ${label} listed sites while total work was zero`);
      }
    }
    metricFailures(group.topSiteShare, `${label}.topSiteShare`);
  };

  if (
    "compositeScore" in report ||
    "compositeScore" in (report.pairedControl ?? {}) ||
    "compositeScore" in (report.adaptation ?? {}) ||
    "compositeScore" in (report.macro ?? {})
  ) {
    failures.push("report must not compute a composite score");
  }

  const reproducibility = report.reproducibility;
  if (!reproducibility || typeof reproducibility !== "object") {
    failures.push("missing reproducible seed/layout/time/commands metadata");
  } else {
    if (reproducibility.seed !== report.fixture?.seed) {
      failures.push("reproducibility seed did not match fixture seed");
    }
    if (
      typeof reproducibility.layout?.fingerprint !== "string" ||
      reproducibility.layout.fingerprint.length === 0
    ) {
      failures.push("reproducibility missing layout fingerprint");
    }
    if (
      report.setup?.layoutFingerprint &&
      reproducibility.layout?.fingerprint &&
      report.setup.layoutFingerprint !== reproducibility.layout.fingerprint
    ) {
      failures.push("reproducibility layout fingerprint did not match setup");
    }
    if (
      !reproducibility.clock ||
      !(reproducibility.clock.fixedStepSeconds > 0) ||
      !(reproducibility.clock.durationSim > 0)
    ) {
      failures.push("reproducibility missing positive fixed clock/duration");
    }
    if (!Array.isArray(reproducibility.commands)) {
      failures.push("reproducibility missing treatment command list");
    } else {
      const treatmentCommands = reproducibility.commands.filter(
        (entry) => entry?.branch === "treatment"
      );
      if (treatmentCommands.length === 0) {
        failures.push("reproducibility recorded no treatment commands");
      }
      const damageCommand = treatmentCommands.find(
        (entry) =>
          entry?.kind === "map-edit" &&
          entry?.action === "right-click" &&
          entry?.cell?.x === damageEdit?.target?.x &&
          entry?.cell?.z === damageEdit?.target?.z
      );
      if (!damageCommand) {
        failures.push("reproducibility did not record the public damage edit command/time");
      }
      const unrelatedCommand = treatmentCommands.find(
        (entry) =>
          entry?.kind === "map-edit" &&
          entry?.tool === unrelatedKind &&
          entry?.action === "left-click" &&
          unrelatedCell &&
          entry?.cell?.x === unrelatedCell.x &&
          entry?.cell?.z === unrelatedCell.z
      );
      if (!unrelatedCommand) {
        failures.push(
          "reproducibility did not record the public Cottage placeStructure edit command/time"
        );
      }
    }
    if (
      !reproducibility.control ||
      !Array.isArray(reproducibility.control.commands) ||
      reproducibility.control.commands.length !== 0
    ) {
      failures.push("control reproducibility must record an empty command list");
    }
  }

  const subjectFraming = report.subjectFraming;
  if (!subjectFraming || typeof subjectFraming !== "object") {
    failures.push("missing separate subject visibility/continuity/framing metrics");
  } else {
    metricFailures(subjectFraming.trackedCaptureCount, "subjectFraming.trackedCaptureCount");
    metricFailures(subjectFraming.clearSubjectShare, "subjectFraming.clearSubjectShare");
    if (!subjectFraming.visibilityCounts || typeof subjectFraming.visibilityCounts !== "object") {
      failures.push("subjectFraming missing visibility counts");
    }
    for (const id of [
      "normal-work",
      "repair-travel",
      "repair-work",
      "resumed-work",
      "reloaded-resumed",
    ]) {
      const row = subjectFraming.actionFraming?.captures?.find(
        (entry) => entry?.id === id
      );
      if (!row) {
        failures.push(`subjectFraming missing action capture ${id}`);
      } else if (row.status !== "clear_focused") {
        failures.push(
          `subjectFraming action capture ${id} was ${row.status} (expected clear_focused)`
        );
      }
    }
    metricFailures(
      subjectFraming.actionFraming?.clearFocusedCount,
      "subjectFraming.actionFraming.clearFocusedCount"
    );
    metricFailures(
      subjectFraming.actionFraming?.clearFocusedShare,
      "subjectFraming.actionFraming.clearFocusedShare"
    );
    for (const id of [
      "bridge-open",
      "bridge-damaged",
      "bridge-repaired",
      "unrelated-edit",
      "reloaded",
      "demolition-removed",
      "demolition-reloaded",
    ]) {
      const row = subjectFraming.consequenceFraming?.captures?.find(
        (entry) => entry?.id === id
      );
      if (!row) {
        failures.push(`subjectFraming missing consequence capture ${id}`);
      } else if (row.framed !== true) {
        failures.push(`subjectFraming consequence capture ${id} was not framed/verified`);
      }
    }
    metricFailures(
      subjectFraming.consequenceFraming?.framedCount,
      "subjectFraming.consequenceFraming.framedCount"
    );
    metricFailures(
      subjectFraming.consequenceFraming?.framedShare,
      "subjectFraming.consequenceFraming.framedShare"
    );
    if (subjectFraming.humanReadability !== "unknown") {
      failures.push("subjectFraming must keep human readability explicitly unknown");
    }
    const repairGroup = subjectFraming.continuity?.groups?.find(
      (group) => Array.isArray(group?.captureIds) && group.captureIds.includes("repair-travel")
    );
    if (!repairGroup || repairGroup.sameSubject !== true) {
      failures.push("subjectFraming repair travel/work continuity was not the same resident");
    }
  }

  if (report.pairedControl?.performed) {
    const adaptation = report.adaptation;
    if (!adaptation || typeof adaptation !== "object") {
      failures.push("missing separate emergent adaptation metrics");
    } else {
      for (const side of ["treatment", "control"]) {
        const branch = adaptation[side];
        if (!branch || typeof branch !== "object") {
          failures.push(`adaptation missing ${side} branch`);
          continue;
        }
        for (const key of [
          "eventCount",
          "excludedIdleEvents",
          "taskAssigned",
          "taskCanceled",
          "routeInvalidated",
          "routeChanged",
          "routeChangeObserved",
          "travelStarted",
          "travelArrived",
          "workCompleted",
          "cargoDelivered",
          "graphReplaced",
          "routeChangedActors",
        ]) {
          metricFailures(branch[key], `adaptation.${side}.${key}`);
        }
        if (!Array.isArray(branch.routeEvents)) {
          failures.push(`adaptation ${side} missing actual route event list`);
        }
        if (!Array.isArray(branch.routeChangedActorIds)) {
          failures.push(`adaptation ${side} missing route actor list`);
        }
        if (!branch.siteActivity) {
          failures.push(`adaptation ${side} missing site activity evidence`);
        } else {
          validateSiteGroup(branch.siteActivity.work, `adaptation.${side}.work`);
          validateSiteGroup(
            branch.siteActivity.deliveries,
            `adaptation.${side}.deliveries`
          );
        }
      }
      if (!adaptation.differences || typeof adaptation.differences !== "object") {
        failures.push("adaptation missing control/treatment differences");
      } else {
        for (const key of [
          "taskAssigned",
          "taskCanceled",
          "routeInvalidated",
          "routeChanged",
          "workCompleted",
          "cargoDelivered",
        ]) {
          validateDifference(
            adaptation.differences[key],
            `adaptation.differences.${key}`
          );
        }
        if (!Array.isArray(adaptation.differences.workBySite) ||
            !Array.isArray(adaptation.differences.deliveriesBySite)) {
          failures.push("adaptation missing by-site control/treatment differences");
        }
      }
    }

    const macro = report.macro;
    if (!macro || !macro.windows || typeof macro.windows !== "object") {
      failures.push("missing matched early/late durable macro metrics");
    } else {
      for (const windowName of ["early", "late"]) {
        const window = macro.windows[windowName];
        if (!window || typeof window !== "object") {
          failures.push(`macro missing ${windowName} matched window`);
          continue;
        }
        if (
          !(isFiniteNumber(window.startSim) &&
            isFiniteNumber(window.endSim) &&
            window.endSim > window.startSim)
        ) {
          failures.push(`macro ${windowName} matched window was not positive`);
          continue;
        }
        for (const side of ["treatment", "control"]) {
          const branch = window[side];
          if (!branch) {
            failures.push(`macro ${windowName} missing ${side} window`);
            continue;
          }
          validateSiteGroup(branch.work, `macro.${windowName}.${side}.work`);
          validateSiteGroup(
            branch.deliveries,
            `macro.${windowName}.${side}.deliveries`
          );
          metricFailures(
            branch.stock?.storedTotal,
            `macro.${windowName}.${side}.stock.storedTotal`
          );
          metricFailures(
            branch.stock?.availableTotal,
            `macro.${windowName}.${side}.stock.availableTotal`
          );
          metricFailures(
            branch.excludedIdleEvents,
            `macro.${windowName}.${side}.excludedIdleEvents`
          );
          if (!branch.sampling || typeof branch.sampling !== "object") {
            failures.push(`macro ${windowName} ${side} missing sampling metadata`);
          }
          if (!branch.availability || typeof branch.availability !== "object") {
            failures.push(`macro ${windowName} ${side} missing available-path evidence`);
          } else if (
            branch.availability.pathAvailable === null &&
            !branch.availability.unavailableReason
          ) {
            failures.push(
              `macro ${windowName} ${side} availability null without unavailableReason`
            );
          }
          if (!branch.actualJourneys || typeof branch.actualJourneys !== "object") {
            failures.push(`macro ${windowName} ${side} missing actual journey/event evidence`);
          } else {
            for (const key of [
              "travelStarted",
              "travelArrived",
              "routeChanged",
              "routeInvalidated",
              "workCompleted",
              "cargoDelivered",
            ]) {
              metricFailures(
                branch.actualJourneys[key],
                `macro.${windowName}.${side}.actualJourneys.${key}`
              );
            }
            if (!Array.isArray(branch.actualJourneys.routeEvents)) {
              failures.push(
                `macro ${windowName} ${side} actualJourneys missing routeEvents list`
              );
            }
          }
        }
        if (
          window.treatment?.startSim !== window.control?.startSim ||
          window.treatment?.endSim !== window.control?.endSim
        ) {
          failures.push(`macro ${windowName} boundaries did not match across branches`);
        }
        if (!window.difference || typeof window.difference !== "object") {
          failures.push(`macro ${windowName} missing treatment/control difference`);
        } else {
          for (const key of [
            "workCompleted",
            "deliveries",
            "stockStoredTotal",
            "stockAvailableTotal",
          ]) {
            validateDifference(
              window.difference[key],
              `macro.${windowName}.difference.${key}`
            );
          }
          if (
            !Array.isArray(window.difference.workBySite) ||
            !Array.isArray(window.difference.deliveriesBySite)
          ) {
            failures.push(`macro ${windowName} missing by-site differences`);
          }
        }
      }
    }
  }

  const protocol = report.unlabeledClipProtocol;
  if (!protocol || protocol.id !== UNLABELED_CLIP_PROTOCOL.id) {
    failures.push("missing short unlabeled clip protocol");
  } else if (
    !Array.isArray(protocol.questions) ||
    protocol.questions.length < 3 ||
    typeof protocol.scoring !== "string" ||
    !protocol.scoring.includes("verbatim")
  ) {
    failures.push("unlabeled clip protocol lacks viewer questions or verbatim scoring rule");
  }
  const viewer = report.viewerComprehension;
  if (!viewer || typeof viewer !== "object") {
    failures.push("missing viewer comprehension status");
  } else if (viewer.protocolId !== UNLABELED_CLIP_PROTOCOL.id) {
    failures.push("viewer comprehension did not reference the unlabeled clip protocol");
  } else if (viewer.status === "not_measured") {
    if (viewer.viewerCount !== null || !viewer.unavailableReason) {
      failures.push(
        "unmeasured viewer comprehension must have null viewerCount and an explicit reason"
      );
    }
  } else if (viewer.status === "measured") {
    if (
      !(viewer.viewerCount >= 2) ||
      !Array.isArray(viewer.viewerResults) ||
      viewer.viewerResults.length < 2
    ) {
      failures.push("comprehension cannot be measured without at least two viewers and results");
    }
  } else {
    failures.push(`unknown viewer comprehension status ${String(viewer.status)}`);
  }

  if (report.visibilityVsReadability?.humanReadability !== "unknown") {
    failures.push("report must keep human readability explicitly unknown");
  }
  if (!report.visibilityVsReadability?.caveat) {
    failures.push("report must distinguish automated visibility from human understanding");
  }
  if (report.clock?.fastForwardUsed !== false || report.clock?.teleportUsed !== false) {
    failures.push("clock intervention/teleport must remain false");
  }
  return {
    ok: failures.length === 0,
    failures,
    gaps: [...new Set([...(report.gaps ?? []), ...gaps])],
  };
}

export function formatVillageProofText(report) {
  const lines = [];
  lines.push(
    `Fresh village integrated proof · seed ${report.fixture?.seed ?? report.seed ?? "?"} · preset ${
      report.fixture?.preset ?? report.preset ?? "?"
    } · live 1× clock · mode ${report.mode ?? "village"}`
  );
  lines.push(
    `Tracked ordinary resident: ${report.trackedWorker?.name ?? "?"} (${
      report.trackedWorker?.id ?? "?"
    }) · ${report.trackedWorker?.siteKind ?? report.trackedWorker?.siteId ?? "?"}`
  );
  const baseline = report.phases?.baseline;
  lines.push(
    `Baseline: sim ${round(baseline?.startSim)}–${round(baseline?.endSim)}s · work observed=${
      baseline?.workObserved === true
    } · metrics D/T/W/Del=${baseline?.events?.decisions ?? "?"}/${
      baseline?.events?.travel ?? "?"
    }/${baseline?.events?.work ?? "?"}/${baseline?.events?.delivery ?? "?"}`
  );
  const repair = report.phases?.damageRepair;
  const repairEvents = repair?.metrics?.overall;
  lines.push(
    `Damage→repair: sim ${round(repair?.damageAtSim)}→${round(repair?.repairedAtSim)}s (${round(
      repair?.durationSeconds
    )}s) · repairer=${repair?.repairWorker?.name ?? "?"} · materials ${
      repair?.materials?.withdrawnDeltaMaterials ?? "?"
    }/${repair?.materials?.consumedDeltaMaterials ?? "?"} · decisions=${
      repair?.metrics?.decisions ?? "?"
    } (assigned=${repairEvents?.taskAssigned ?? "?"} canceled=${repairEvents?.taskCanceled ?? "?"} idle=${repairEvents?.residentIdle ?? "?"}) travel=${
      repair?.metrics?.travel ?? "?"
    } work=${repair?.metrics?.work ?? "?"} repairWork=${round(repair?.repairTrace?.repairWorkSeconds)}s`
  );
  const resumed = report.phases?.resumed;
  lines.push(
    `Resumed: sim ${round(resumed?.startSim)}–${round(resumed?.endSim)}s · resumed worker=${
      resumed?.resumedWorker?.name ?? "?"
    } · work=${resumed?.metrics?.work ?? "?"} delivery=${
      resumed?.metrics?.delivery ?? "?"
    } (cargoDelivered=${resumed?.metrics?.overall?.cargoDelivered ?? "?"})`
  );
  const reload = report.phases?.reload;
  lines.push(
    `Unrelated edit→reload: cell ${
      report.mapEdits?.unrelatedPlace?.cell
        ? `${report.mapEdits.unrelatedPlace.cell.x},${report.mapEdits.unrelatedPlace.cell.z}`
        : "?"
    } · preserved crossing=${reload?.crossingPreserved === true} repair=${
      reload?.repairPreserved === true
    } edit=${reload?.unrelatedEditPreserved === true} stateEqual=${Object.values(
      reload?.stateEqual ?? {}
    ).every(Boolean)} · continued=${
      reload?.continued?.recoveredWorkAfterReload === true
    }`
  );
  const demolition = report.demolition;
  lines.push(
    `Demolition (Shift+right-click): distinct=${demolition?.distinctFromDamage === true} · repairSitePresent=${
      demolition?.edit?.after?.repairSitePresent
    } · repairEvents=${demolition?.window?.bridgeRepairedEvents ?? "?"} · materialsΔ=${
      demolition?.window?.materialsWithdrawnDelta ?? "?"
    }/${demolition?.window?.materialsConsumedDelta ?? "?"} · reload-closed=${
      demolition?.reload?.crossingRemainsClosed === true
    }`
  );
  if (report.pairedControl?.performed) {
    const control = report.pairedControl;
    lines.push(
      `Paired no-edit control: ${round(control.durationSim)}s · repair-window treatment D/T/W/Del=${
        control.windows?.repairResponse?.treatment?.events?.decisions ?? "?"
      }/${control.windows?.repairResponse?.treatment?.events?.travel ?? "?"}/${
        control.windows?.repairResponse?.treatment?.events?.work ?? "?"
      }/${control.windows?.repairResponse?.treatment?.events?.delivery ?? "?"} vs control ${
        control.windows?.repairResponse?.control?.events?.decisions ?? "?"
      }/${control.windows?.repairResponse?.control?.events?.travel ?? "?"}/${
        control.windows?.repairResponse?.control?.events?.work ?? "?"
      }/${control.windows?.repairResponse?.control?.events?.delivery ?? "?"}`
    );
  }
  if (report.subjectFraming) {
    const framing = report.subjectFraming;
    lines.push(
      `Subject framing (automated, not comprehension): tracked=${
        framing.trackedCaptureCount?.value ?? "unavailable"
      } · clear share=${framing.clearSubjectShare?.value ?? "unavailable"}${
        framing.clearSubjectShare?.unavailableReason
          ? ` (${framing.clearSubjectShare.unavailableReason})`
          : ""
      } · action clear/focused=${
        framing.actionFraming?.clearFocusedCount?.value ?? "unavailable"
      }/${
        framing.actionFraming?.expectedCaptureIds?.length ?? "unavailable"
      } · consequence framed=${
        framing.consequenceFraming?.framedCount?.value ?? "unavailable"
      }/${
        framing.consequenceFraming?.expectedCaptureIds?.length ?? "unavailable"
      }`
    );
  }
  if (report.adaptation && report.adaptation.treatment && report.adaptation.control) {
    const a = report.adaptation;
    lines.push(
      `Adaptation (actual events, idle churn excluded): travelStarted T/C=${
        a.treatment.travelStarted?.value ?? "?"
      }/${a.control.travelStarted?.value ?? "?"} · routeChanged T/C=${
        a.treatment.routeChanged?.value ?? "?"
      }/${a.control.routeChanged?.value ?? "?"} · routeInvalidated T/C=${
        a.treatment.routeInvalidated?.value ?? "?"
      }/${a.control.routeInvalidated?.value ?? "?"} · workCompleted T/C=${
        a.treatment.workCompleted?.value ?? "?"
      }/${a.control.workCompleted?.value ?? "?"} · cargoDelivered T/C=${
        a.treatment.cargoDelivered?.value ?? "?"
      }/${a.control.cargoDelivered?.value ?? "?"} · excluded idle T/C=${
        a.treatment.excludedIdleEvents?.value ?? "?"
      }/${a.control.excludedIdleEvents?.value ?? "?"}`
    );
  }
  if (report.macro?.windows) {
    for (const windowName of ["early", "late"]) {
      const window = report.macro.windows[windowName];
      if (!window) continue;
      lines.push(
        `Macro ${windowName}: sim ${round(window.startSim)}–${round(
          window.endSim
        )}s · work T/C=${window.treatment?.work?.total?.value ?? "?"}/${
          window.control?.work?.total?.value ?? "?"
        } · deliveries T/C=${
          window.treatment?.deliveries?.total?.value ?? "?"
        }/${window.control?.deliveries?.total?.value ?? "?"} · stock T/C=${
          window.treatment?.stock?.storedTotal?.value ?? "unavailable"
        }/${window.control?.stock?.storedTotal?.value ?? "unavailable"} · pathAvailable T/C=${
          window.treatment?.availability?.pathAvailable ?? "unavailable"
        }/${window.control?.availability?.pathAvailable ?? "unavailable"} · actual travel T/C=${
          window.treatment?.actualJourneys?.travelStarted?.value ?? "?"
        }/${window.control?.actualJourneys?.travelStarted?.value ?? "?"}`
      );
    }
  }
  lines.push(
    `Viewer protocol: ${report.unlabeledClipProtocol?.id ?? "missing"} · comprehension=${
      report.viewerComprehension?.status ?? "missing"
    }${report.viewerComprehension?.unavailableReason ? ` (${report.viewerComprehension.unavailableReason})` : ""}`
  );
  lines.push(
    `Captures: ${(report.captures ?? []).length} main PNG(s) + ${
      (report.demolition?.captures ?? []).length
    } demolition PNG(s) · video: ${report.video?.file ?? "none"} · visibility vs human understanding: automated projection/occlusion only; humanReadability=${
      report.visibilityVsReadability?.humanReadability ?? "unknown"
    }`
  );
  for (const failure of report.failures ?? []) lines.push(`FAIL: ${failure}`);
  for (const gap of report.gaps ?? []) lines.push(`GAP: ${gap}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Paired separate metrics: framing, adaptation and durable macro windows
// ---------------------------------------------------------------------------

export const VILLAGE_IDLE_TRACE_KINDS = Object.freeze([
  "resident_idle",
  "resident_hungry",
]);

export const UNLABELED_CLIP_PROTOCOL = Object.freeze({
  id: "village-unlabeled-clip-v1",
  audience:
    "at least two viewers who have not seen the edit brief, HUD, report or labels",
  clipLengthSeconds: 45,
  requiredClips: Object.freeze([
    "ordinary work at 1x with the HUD hidden before the edit",
    "the real map edit and first visible resident response, unlabeled",
    "the resulting consequence and any recovery or persistent change",
  ]),
  recording:
    "Record 1x HUD-hidden gameplay with no captions, annotations, cursor highlights, teleporting or fast-forward; keep the edit and ordinary periods in one continuous clip when possible.",
  questions: Object.freeze([
    "What changed?",
    "Who did something different, and why?",
    "What happened as a result?",
    "What would you try next?",
  ]),
  scoring:
    "Record each viewer's answers verbatim. Count a viewer as able to explain the chain only when they name the cause, the responding resident/action and the consequence in order. Missing answers or fewer than two viewers stay unavailable and are never counted as success. Automated visibility metrics never substitute for viewers.",
});

export function isIdleTraceEvent(event) {
  return (
    typeof event?.kind === "string" &&
    VILLAGE_IDLE_TRACE_KINDS.includes(event.kind)
  );
}

/** Explicit metric semantics: finite observed numbers (including zero) or null + reason. */
export function createMetricValue(value, unit, options = {}) {
  const numerator = isFiniteNumber(options.numerator)
    ? round(options.numerator, 4)
    : undefined;
  const denominator = isFiniteNumber(options.denominator)
    ? round(options.denominator, 4)
    : undefined;
  if (!isFiniteNumber(value)) {
    return {
      value: null,
      unit,
      ...(numerator !== undefined ? { numerator } : {}),
      ...(denominator !== undefined ? { denominator } : {}),
      unavailableReason: options.unavailableReason ?? "not_observed",
    };
  }
  return {
    value: round(value, 4),
    unit,
    ...(numerator !== undefined ? { numerator } : {}),
    ...(denominator !== undefined ? { denominator } : {}),
  };
}

export function shareMetricValue(numerator, denominator, unavailableReason = "no_denominator") {
  if (!isFiniteNumber(denominator) || denominator <= 0) {
    return createMetricValue(null, "share", {
      numerator: isFiniteNumber(numerator) ? numerator : 0,
      denominator: isFiniteNumber(denominator) ? denominator : 0,
      unavailableReason,
    });
  }
  return createMetricValue(numerator / denominator, "share", {
    numerator,
    denominator,
  });
}

export function differenceMetricValue(treatment, control, unit) {
  if (!treatment || !control || treatment.value === null || control.value === null) {
    return {
      value: null,
      treatment: treatment?.value ?? null,
      control: control?.value ?? null,
      unit,
      unavailableReason:
        treatment?.unavailableReason ??
        control?.unavailableReason ??
        "comparison_metric_unavailable",
    };
  }
  return {
    value: round(treatment.value - control.value, 4),
    treatment: treatment.value,
    control: control.value,
    unit,
  };
}

function eventInProofWindow(event, options) {
  const time = isFiniteNumber(event?.time) ? event.time : null;
  if (time === null) return false;
  const start = isFiniteNumber(options.startSim) ? options.startSim : -Infinity;
  const end = isFiniteNumber(options.endSim) ? options.endSim : Infinity;
  const includeStart = options.includeStart !== false;
  const includeEnd = options.includeEnd !== false;
  if (includeStart ? time < start - EPSILON : time <= start + EPSILON) return false;
  if (includeEnd ? time > end + EPSILON : time >= end - EPSILON) return false;
  return true;
}

export function listIdleTraceEvents(events, options = {}) {
  return (Array.isArray(events) ? events : []).filter(
    (event) => event && eventInProofWindow(event, options) && isIdleTraceEvent(event)
  );
}

export function filterNonIdleEvents(events, options = {}) {
  const list = Array.isArray(events) ? events : [];
  const selected = [];
  let excludedIdleEvents = 0;
  for (const event of list) {
    if (!event || !eventInProofWindow(event, options)) continue;
    if (isIdleTraceEvent(event)) {
      excludedIdleEvents += 1;
      continue;
    }
    selected.push(event);
  }
  return { events: selected, excludedIdleEvents };
}

function siteKindFromCatalog(siteKinds, siteId) {
  if (!siteKinds) return "unknown";
  if (siteKinds instanceof Map) return siteKinds.get(siteId) ?? "unknown";
  return siteKinds[siteId] ?? "unknown";
}

export function collectSiteKinds(sources) {
  const out = {};
  for (const source of Array.isArray(sources) ? sources : [sources]) {
    if (!source) continue;
    const workSites = Array.isArray(source.workSites)
      ? source.workSites
      : Array.isArray(source.setup?.workSites)
        ? source.setup.workSites
        : [];
    for (const site of workSites) {
      if (!site || typeof site.id !== "string") continue;
      if (!out[site.id] || out[site.id] === "unknown") {
        out[site.id] = typeof site.kind === "string" ? site.kind : "unknown";
      }
    }
    const coreSites = Array.isArray(source.core?.sites)
      ? source.core.sites
      : Array.isArray(source.sites)
        ? source.sites
        : Array.isArray(source.setup?.core?.sites)
          ? source.setup.core.sites
          : [];
    for (const site of coreSites) {
      if (!site || typeof site.id !== "string") continue;
      if (!out[site.id] || out[site.id] === "unknown") {
        out[site.id] = typeof site.kind === "string" ? site.kind : "unknown";
      }
    }
  }
  return out;
}

function summarizeSiteGroupMap(counts, total, siteKinds, unavailableReason) {
  const sites = [...counts.entries()]
    .sort(
      (left, right) =>
        right[1] - left[1] ||
        String(left[0]).localeCompare(String(right[0]))
    )
    .map(([siteId, count]) => ({
      siteId,
      siteKind: siteKindFromCatalog(siteKinds, siteId),
      count: createMetricValue(count, "events"),
      share: shareMetricValue(count, total, unavailableReason),
    }));
  const top = sites[0] ?? null;
  return {
    total: createMetricValue(total, "events"),
    sites,
    topSiteShare: top
      ? shareMetricValue(top.count.value ?? 0, total, unavailableReason)
      : createMetricValue(null, "share", {
          numerator: 0,
          denominator: 0,
          unavailableReason,
        }),
  };
}

/**
 * Counts actual work completions and deliveries by site in a window. Idle
 * notices are excluded explicitly; missing events still produce an observed
 * zero total while shares stay null.
 */
export function summarizeEventSiteActivity(events, options = {}) {
  const siteKinds = options.siteKinds ?? {};
  const windowOptions = {
    startSim: options.startSim,
    endSim: options.endSim,
    includeStart: options.includeStart,
    includeEnd: options.includeEnd,
  };
  const selected = [];
  let excludedIdleEvents = 0;
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || !eventInProofWindow(event, windowOptions)) continue;
    if (isIdleTraceEvent(event)) {
      excludedIdleEvents += 1;
      continue;
    }
    selected.push(event);
  }
  const workCounts = new Map();
  const deliveryCounts = new Map();
  let workTotal = 0;
  let deliveryTotal = 0;
  for (const event of selected) {
    if (event.kind === "work_completed" && typeof event.siteId === "string") {
      workCounts.set(event.siteId, (workCounts.get(event.siteId) ?? 0) + 1);
      workTotal += 1;
    } else if (
      event.kind === "cargo_delivered" &&
      typeof event.siteId === "string"
    ) {
      deliveryCounts.set(event.siteId, (deliveryCounts.get(event.siteId) ?? 0) + 1);
      deliveryTotal += 1;
    }
  }
  return {
    startSim: isFiniteNumber(options.startSim) ? round(options.startSim, 4) : null,
    endSim: isFiniteNumber(options.endSim) ? round(options.endSim, 4) : null,
    excludedIdleEvents: createMetricValue(excludedIdleEvents, "events"),
    work: {
      metric: "work",
      ...summarizeSiteGroupMap(
        workCounts,
        workTotal,
        siteKinds,
        "no_work_completed_events"
      ),
    },
    deliveries: {
      metric: "delivery",
      ...summarizeSiteGroupMap(
        deliveryCounts,
        deliveryTotal,
        siteKinds,
        "no_delivery_events"
      ),
    },
  };
}

/**
 * Reports actual route/adaptation events separately from idle trace churn.
 * No reroute, detour or success is inferred when no event was observed.
 */
export function summarizeAdaptationEvents(events, options = {}) {
  const windowOptions = {
    startSim: options.startSim,
    endSim: options.endSim,
    includeStart: options.includeStart,
    includeEnd: options.includeEnd,
  };
  const { events: selected, excludedIdleEvents } = filterNonIdleEvents(
    events,
    windowOptions
  );
  const count = (kind) => selected.filter((event) => event.kind === kind).length;
  const routeEvents = selected
    .filter(
      (event) =>
        event.kind === "route_invalidated" || event.kind === "route_changed"
    )
    .map((event) => ({
      id: event.id ?? null,
      time: round(event.time, 3),
      kind: event.kind,
      actorId: event.actorId ?? null,
      siteId: event.siteId ?? null,
      nodeId: event.nodeId ?? null,
      edgeId: event.edgeId ?? null,
      summary: clampText(event.summary, 200),
    }));
  const actorIds = [
    ...new Set(
      routeEvents
        .map((event) => event.actorId)
        .filter((id) => typeof id === "string" && id.length > 0)
    ),
  ].sort();
  return {
    startSim: isFiniteNumber(options.startSim) ? round(options.startSim, 4) : null,
    endSim: isFiniteNumber(options.endSim) ? round(options.endSim, 4) : null,
    eventCount: createMetricValue(selected.length, "events"),
    excludedIdleEvents: createMetricValue(excludedIdleEvents, "events"),
    taskAssigned: createMetricValue(count("task_assigned"), "events"),
    taskCanceled: createMetricValue(count("task_canceled"), "events"),
    taskCompleted: createMetricValue(count("task_completed"), "events"),
    routeInvalidated: createMetricValue(count("route_invalidated"), "events"),
    routeChanged: createMetricValue(count("route_changed"), "events"),
    routeChangeObserved: createMetricValue(
      routeEvents.length,
      "events"
    ),
    travelStarted: createMetricValue(count("travel_started"), "events"),
    travelArrived: createMetricValue(count("travel_arrived"), "events"),
    workStarted: createMetricValue(count("work_started"), "events"),
    workCompleted: createMetricValue(count("work_completed"), "events"),
    cargoDelivered: createMetricValue(count("cargo_delivered"), "events"),
    graphReplaced: createMetricValue(count("graph_replaced"), "events"),
    routeChangedActors: createMetricValue(actorIds.length, "actors"),
    routeChangedActorIds: actorIds,
    routeEvents,
  };
}

export function selectStoreCell(sample, fallback = { x: 13, z: 14 }) {
  const sites = Array.isArray(sample?.workSites) ? sample.workSites : [];
  for (const kind of ["store", "storehouse", "market", "inn", "tower"]) {
    const match = sites.find(
      (site) =>
        site?.kind === kind &&
        isFiniteNumber(site.cell?.x) &&
        isFiniteNumber(site.cell?.z)
    );
    if (match) return { x: Math.round(match.cell.x), z: Math.round(match.cell.z) };
  }
  const coreSites = Array.isArray(sample?.core?.sites) ? sample.core.sites : [];
  for (const site of coreSites) {
    if (site?.kind !== "store" && site?.kind !== "storehouse") continue;
    const nodeId = Array.isArray(site.nodeIds) ? site.nodeIds[0] : null;
    const match = /^cell:(-?\d+),(-?\d+)$/.exec(String(nodeId ?? ""));
    if (match) return { x: Number(match[1]), z: Number(match[2]) };
  }
  return { x: fallback.x, z: fallback.z };
}

function parseCellKey(value) {
  const match = /^(-?\d+),(-?\d+)$/.exec(String(value ?? ""));
  if (!match) return null;
  const x = Number(match[1]);
  const z = Number(match[2]);
  if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
  return { x, z };
}

/**
 * Picks deterministic unoccupied walkable land cells for the unrelated public
 * Cottage edit. Uses the live walkable graph nodes when present (excluding
 * water, cliffs and occupied structure footprints) and excludes explicit
 * placements/endpoints/approaches, work sites and approaches, trees, positive
 * heights, residents and any inspected stairs so another layout works without
 * hardcoding one layout's coordinates.
 */
export function selectUnrelatedPlaceCells(sample, bridgeCell = null, preferred = { x: 16, z: 6 }) {
  if (!sample) return [];
  const size = isFiniteNumber(sample.size) ? sample.size : VILLAGE_GRID_SIZE;
  const blocked = new Set();
  const block = (cell) => {
    if (
      cell &&
      Number.isInteger(cell.x) &&
      Number.isInteger(cell.z) &&
      cell.x >= 0 &&
      cell.z >= 0 &&
      cell.x < size &&
      cell.z < size
    ) {
      blocked.add(`${cell.x},${cell.z}`);
    }
  };
  block(bridgeCell);
  block(sample.bridgeCell);
  for (const bridge of sample.bridges ?? []) {
    for (const cell of bridge?.cells ?? []) block(cell);
    for (const cell of bridge?.endpoints ?? []) block(cell);
  }
  for (const bridge of sample.graph?.bridges ?? []) {
    for (const cell of bridge?.cells ?? []) block(cell);
    for (const cell of bridge?.endpoints ?? []) block(cell);
  }
  for (const placement of sample.place?.placements ?? []) {
    for (const cell of placement?.cells ?? []) block(cell);
    for (const cell of placement?.endpoints ?? []) block(cell);
    if (placement?.approach) block(placement.approach);
  }
  for (const site of sample.workSites ?? []) block(site?.cell);
  for (const site of sample.core?.sites ?? []) {
    const idMatch = /^[a-z_]+:(-?\d+),(-?\d+)$/i.exec(String(site?.id ?? ""));
    if (idMatch) block({ x: Number(idMatch[1]), z: Number(idMatch[2]) });
    for (const nodeId of site?.nodeIds ?? []) {
      const match = /^cell:(-?\d+),(-?\d+)$/.exec(String(nodeId));
      if (match) block({ x: Number(match[1]), z: Number(match[2]) });
    }
  }
  const treeCells = Array.isArray(sample.place?.treeCells)
    ? sample.place.treeCells
    : Array.isArray(sample.place?.trees)
      ? sample.place.trees
      : [];
  for (const tree of treeCells) {
    if (typeof tree === "string") {
      const cell = parseCellKey(tree);
      if (cell) block(cell);
    } else if (tree && typeof tree === "object") {
      block(tree);
    }
  }
  for (const [key, height] of Object.entries(sample.place?.heights ?? {})) {
    if (isFiniteNumber(height) && height > EPSILON) {
      const cell = parseCellKey(key);
      if (cell) block(cell);
    }
  }
  const stairCells = Array.isArray(sample.place?.stairs)
    ? sample.place.stairs
    : Array.isArray(sample.place?.stairCells)
      ? sample.place.stairCells
      : Array.isArray(sample.stairs)
        ? sample.stairs
        : [];
  for (const stair of stairCells) {
    if (typeof stair === "string") {
      const cell = parseCellKey(stair);
      if (cell) block(cell);
    } else if (stair && typeof stair === "object") {
      block(stair);
    }
  }
  for (const resident of sample.renderedResidents ?? []) {
    if (isFiniteNumber(resident?.gridX) && isFiniteNumber(resident?.gridZ)) {
      block({ x: Math.round(resident.gridX), z: Math.round(resident.gridZ) });
    } else if (isFiniteNumber(resident?.x) && isFiniteNumber(resident?.z)) {
      block({ x: Math.round(resident.x), z: Math.round(resident.z) });
    }
  }
  for (const resident of sample.residents ?? []) {
    if (isFiniteNumber(resident?.x) && isFiniteNumber(resident?.z)) {
      block({ x: Math.round(resident.x), z: Math.round(resident.z) });
    }
  }
  const rawGraphNodes = Array.isArray(sample.core?.graphNodes)
    ? sample.core.graphNodes
    : Array.isArray(sample.core?.graph?.nodes)
      ? sample.core.graph.nodes
      : null;
  const walkable = rawGraphNodes
    ? new Set(
        rawGraphNodes
          .map((nodeId) => {
            const match = /^cell:(-?\d+),(-?\d+)$/.exec(String(nodeId));
            return match ? `${Number(match[1])},${Number(match[2])}` : null;
          })
          .filter(Boolean)
      )
    : null;
  const terrainRows = Array.isArray(sample.place?.terrain)
    ? sample.place.terrain
    : null;
  const isWalkableTerrain = (cell) => {
    if (!terrainRows) return true;
    const row = terrainRows[cell.z];
    const entry = Array.isArray(row) ? row[cell.x] : null;
    const kind =
      typeof entry === "string"
        ? entry
        : entry && typeof entry === "object"
          ? entry.kind
          : null;
    return kind !== "water" && kind !== "cliff";
  };
  const isFree = (cell) => {
    if (
      !cell ||
      !Number.isInteger(cell.x) ||
      !Number.isInteger(cell.z) ||
      cell.x < 0 ||
      cell.z < 0 ||
      cell.x >= size ||
      cell.z >= size
    ) {
      return false;
    }
    const key = `${cell.x},${cell.z}`;
    if (blocked.has(key)) return false;
    if (walkable && !walkable.has(key)) return false;
    return isWalkableTerrain(cell);
  };
  const candidates = [];
  const seen = new Set();
  const add = (cell) => {
    if (!isFree(cell)) return;
    const key = `${cell.x},${cell.z}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ x: cell.x, z: cell.z });
  };
  if (
    preferred &&
    Number.isInteger(preferred.x) &&
    Number.isInteger(preferred.z)
  ) {
    add(preferred);
  }
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      add({ x, z });
    }
  }
  return candidates;
}

export function selectUnrelatedPlaceCell(sample, bridgeCell = null, preferred = { x: 16, z: 6 }) {
  return selectUnrelatedPlaceCells(sample, bridgeCell, preferred)[0] ?? null;
}

function fnvHash(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

/** Stable seed/layout identity for comparable live reports. */
export function layoutFingerprintFromSample(sample) {
  if (!sample) return null;
  const heights = Object.entries(sample.place?.heights ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => [key, round(value, 4)]);
  const treeSource = Array.isArray(sample.place?.treeCells)
    ? sample.place.treeCells
    : Array.isArray(sample.place?.trees)
      ? sample.place.trees
      : [];
  const trees = [...treeSource].sort();
  const bridges = [...(sample.bridges ?? sample.graph?.bridges ?? [])]
    .map((bridge) => ({
      id: bridge?.id ?? null,
      open: bridge?.open !== false,
      cells: (bridge?.cells ?? []).map((cell) => `${cell?.x},${cell?.z}`).sort(),
    }))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const workSites = [...(sample.workSites ?? [])]
    .map((site) => ({
      id: site?.id ?? null,
      kind: site?.kind ?? null,
      cell: site?.cell ? `${site.cell.x},${site.cell.z}` : null,
    }))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const payload = {
    seed: sample.seed ?? sample.place?.seed ?? null,
    preset: sample.preset ?? sample.place?.preset ?? null,
    placeSeed: sample.place?.seed ?? sample.seed ?? null,
    heights,
    trees,
    treeCount: isFiniteNumber(sample.place?.trees)
      ? sample.place.trees
      : trees.length,
    bridges,
    bridgeCell: sample.bridgeCell
      ? `${sample.bridgeCell.x},${sample.bridgeCell.z}`
      : null,
    placements: [...(sample.place?.placements ?? [])]
      .map((placement) => ({
        id: placement?.id ?? null,
        status: placement?.status ?? null,
        variant: placement?.variant ?? null,
        cells: (placement?.cells ?? [])
          .map((cell) => `${cell?.x},${cell?.z}`)
          .sort(),
        endpoints: (placement?.endpoints ?? [])
          .map((cell) => `${cell?.x},${cell?.z}`)
          .sort(),
      }))
      .sort((left, right) => String(left.id).localeCompare(String(right.id))),
    graph: {
      nodes: sample.graph?.nodes ?? null,
      edges: sample.graph?.edges ?? null,
      summary: sample.graph?.summary ?? null,
    },
    workSites,
  };
  const hash = fnvHash(JSON.stringify(payload));
  return `${hash}-${sample.graph?.nodes ?? "?"}n-${sample.graph?.edges ?? "?"}e-${workSites.length}s`;
}

function flattenCreditForMetrics(input, out = {}, prefix = "") {
  if (!input || typeof input !== "object") return out;
  for (const [key, value] of Object.entries(input)) {
    const nextKey = prefix ? `${prefix}:${key}` : key;
    if (isFiniteNumber(value)) out[nextKey] = round(value, 4);
    else if (value && typeof value === "object" && !Array.isArray(value)) {
      flattenCreditForMetrics(value, out, nextKey);
    }
  }
  return out;
}

function nearestTimelineSample(timeline, simTime, toleranceSeconds = 1) {
  const rows = Array.isArray(timeline) ? timeline : [];
  if (!isFiniteNumber(simTime) || rows.length === 0) {
    return { row: null, sampledSim: null, distanceSeconds: null };
  }
  let best = null;
  let bestDistance = Infinity;
  for (const row of rows) {
    if (!row || !isFiniteNumber(row.simTime)) continue;
    const distance = Math.abs(row.simTime - simTime);
    if (distance < bestDistance) {
      best = row;
      bestDistance = distance;
    }
  }
  if (!best || bestDistance > toleranceSeconds + EPSILON) {
    return {
      row: null,
      sampledSim: best ? round(best.simTime, 4) : null,
      distanceSeconds: best ? round(bestDistance, 4) : null,
    };
  }
  return {
    row: best,
    sampledSim: round(best.simTime, 4),
    distanceSeconds: round(bestDistance, 4),
  };
}

function deltaCreditRecords(startFlat, endFlat, prefix) {
  const keys = new Set(
    [...Object.keys(startFlat), ...Object.keys(endFlat)]
      .filter((key) => key === prefix || key.startsWith(`${prefix}:`))
  );
  const out = {};
  for (const key of [...keys].sort()) {
    const difference = (endFlat[key] ?? 0) - (startFlat[key] ?? 0);
    out[key] = round(difference, 4);
  }
  return out;
}

/**
 * Macro snapshot for one matched simulation-time window. Uses actual event
 * counts plus nearest timeline credit/stock samples; missing samples produce
 * null metrics with a reason instead of zero.
 */
export function summarizeTimelineMacroWindow({
  events,
  timeline,
  startSim,
  endSim,
  siteKinds = {},
  toleranceSeconds = 1,
}) {
  const startSample = nearestTimelineSample(timeline, startSim, toleranceSeconds);
  const endSample = nearestTimelineSample(timeline, endSim, toleranceSeconds);
  const startCredits = startSample.row
    ? flattenCreditForMetrics(startSample.row.credits)
    : null;
  const endCredits = endSample.row
    ? flattenCreditForMetrics(endSample.row.credits)
    : null;
  const siteActivity = summarizeEventSiteActivity(events, {
    startSim,
    endSim,
    includeStart: true,
    includeEnd: true,
    siteKinds,
  });
  const endReason =
    endSample.row === null
      ? "timeline_sample_missing_at_window_end"
      : null;
  const startReason =
    startSample.row === null
      ? "timeline_sample_missing_at_window_start"
      : null;
  const stockMetric = (key, unit = "units") =>
    endCredits
      ? createMetricValue(endCredits[key] ?? 0, unit)
      : createMetricValue(null, unit, {
          unavailableReason: endReason ?? "stock_unavailable",
        });
  const stockDeltaMetric = (key, unit = "units") =>
    endCredits && startCredits
      ? createMetricValue((endCredits[key] ?? 0) - (startCredits[key] ?? 0), unit)
      : createMetricValue(null, unit, {
          unavailableReason:
            endReason ?? startReason ?? "stock_delta_unavailable",
        });
  const adaptation = summarizeAdaptationEvents(events, {
    startSim,
    endSim,
    includeStart: true,
    includeEnd: true,
  });
  const endGraph = endSample.row?.graph ?? null;
  const availabilityUnavailableReason =
    endSample.row === null
      ? "timeline_sample_missing_at_window_end"
      : !endGraph
        ? "graph_observation_missing_at_window_end"
        : null;
  return {
    startSim: round(startSim, 4),
    endSim: round(endSim, 4),
    durationSeconds: round(Math.max(0, endSim - startSim), 4),
    sampling: {
      toleranceSeconds,
      start: {
        requestedSim: round(startSim, 4),
        sampledSim: startSample.sampledSim,
        distanceSeconds: startSample.distanceSeconds,
        available: startSample.row !== null,
      },
      end: {
        requestedSim: round(endSim, 4),
        sampledSim: endSample.sampledSim,
        distanceSeconds: endSample.distanceSeconds,
        available: endSample.row !== null,
      },
    },
    excludedIdleEvents: siteActivity.excludedIdleEvents,
    work: siteActivity.work,
    deliveries: siteActivity.deliveries,
    availability: {
      pathAvailable: endGraph ? endGraph.connected === true : null,
      unavailableReason: availabilityUnavailableReason,
      graph: endGraph,
      note:
        "Available path comes from observed graph connectivity at the window end; it is not evidence that a resident traveled it.",
    },
    actualJourneys: {
      travelStarted: adaptation.travelStarted,
      travelArrived: adaptation.travelArrived,
      routeChanged: adaptation.routeChanged,
      routeInvalidated: adaptation.routeInvalidated,
      taskAssigned: adaptation.taskAssigned,
      taskCanceled: adaptation.taskCanceled,
      workCompleted: adaptation.workCompleted,
      cargoDelivered: adaptation.cargoDelivered,
      routeEvents: adaptation.routeEvents,
      excludedIdleEvents: adaptation.excludedIdleEvents,
    },
    stock: {
      storedTotal: stockMetric("storeCargoTotal"),
      availableTotal: stockMetric("storeAvailableTotal"),
      committedTotal: stockMetric("storeCommittedTotal"),
      stores: endSample.row ? endSample.row.storeStock ?? null : null,
    },
    stockDelta: {
      storedTotal: stockDeltaMetric("storeCargoTotal"),
      availableTotal: stockDeltaMetric("storeAvailableTotal"),
      committedTotal: stockDeltaMetric("storeCommittedTotal"),
    },
    ledgerDelta: {
      produced: startCredits && endCredits
        ? deltaCreditRecords(startCredits, endCredits, "produced")
        : null,
      delivered: startCredits && endCredits
        ? deltaCreditRecords(startCredits, endCredits, "delivered")
        : null,
      withdrawn: startCredits && endCredits
        ? deltaCreditRecords(startCredits, endCredits, "withdrawn")
        : null,
      consumed: startCredits && endCredits
        ? deltaCreditRecords(startCredits, endCredits, "consumed")
        : null,
      lost: startCredits && endCredits
        ? deltaCreditRecords(startCredits, endCredits, "lost")
        : null,
    },
  };
}

export function compareSiteShareGroups(treatmentGroup, controlGroup) {
  const left = new Map(
    (treatmentGroup?.sites ?? []).map((site) => [site.siteId, site])
  );
  const right = new Map(
    (controlGroup?.sites ?? []).map((site) => [site.siteId, site])
  );
  const ids = [...new Set([...left.keys(), ...right.keys()])].sort();
  return ids.map((siteId) => {
    const treatmentSite = left.get(siteId) ?? null;
    const controlSite = right.get(siteId) ?? null;
    return {
      siteId,
      siteKind: treatmentSite?.siteKind ?? controlSite?.siteKind ?? "unknown",
      treatmentCount: treatmentSite?.count ?? null,
      controlCount: controlSite?.count ?? null,
      countDifference: differenceMetricValue(
        treatmentSite?.count ?? null,
        controlSite?.count ?? null,
        "events"
      ),
      treatmentShare: treatmentSite?.share ?? null,
      controlShare: controlSite?.share ?? null,
      shareDifference: differenceMetricValue(
        treatmentSite?.share ?? null,
        controlSite?.share ?? null,
        "share"
      ),
    };
  });
}

export function compareMatchedMacroWindows(treatmentWindow, controlWindow) {
  return {
    startSim: treatmentWindow.startSim,
    endSim: treatmentWindow.endSim,
    durationSeconds: treatmentWindow.durationSeconds,
    treatment: treatmentWindow,
    control: controlWindow,
    difference: {
      workCompleted: differenceMetricValue(
        treatmentWindow.work.total,
        controlWindow.work.total,
        "events"
      ),
      deliveries: differenceMetricValue(
        treatmentWindow.deliveries.total,
        controlWindow.deliveries.total,
        "events"
      ),
      stockStoredTotal: differenceMetricValue(
        treatmentWindow.stock.storedTotal,
        controlWindow.stock.storedTotal,
        "units"
      ),
      stockAvailableTotal: differenceMetricValue(
        treatmentWindow.stock.availableTotal,
        controlWindow.stock.availableTotal,
        "units"
      ),
      pathAvailability: {
        treatment:
          treatmentWindow.availability?.pathAvailable === undefined
            ? null
            : treatmentWindow.availability.pathAvailable,
        control:
          controlWindow.availability?.pathAvailable === undefined
            ? null
            : controlWindow.availability.pathAvailable,
        differs:
          treatmentWindow.availability?.pathAvailable === null ||
          treatmentWindow.availability?.pathAvailable === undefined ||
          controlWindow.availability?.pathAvailable === null ||
          controlWindow.availability?.pathAvailable === undefined
            ? null
            : treatmentWindow.availability.pathAvailable !==
              controlWindow.availability.pathAvailable,
      },
      workBySite: compareSiteShareGroups(
        treatmentWindow.work,
        controlWindow.work
      ),
      deliveriesBySite: compareSiteShareGroups(
        treatmentWindow.deliveries,
        controlWindow.deliveries
      ),
    },
  };
}

export function buildMatchedMacroWindows({
  treatmentEvents,
  controlEvents,
  treatmentTimeline,
  controlTimeline,
  early,
  late,
  siteKinds = {},
  toleranceSeconds = 1,
}) {
  const build = (bounds) => {
    const treatment = summarizeTimelineMacroWindow({
      events: treatmentEvents,
      timeline: treatmentTimeline,
      startSim: bounds.startSim,
      endSim: bounds.endSim,
      siteKinds,
      toleranceSeconds,
    });
    const control = summarizeTimelineMacroWindow({
      events: controlEvents,
      timeline: controlTimeline,
      startSim: bounds.startSim,
      endSim: bounds.endSim,
      siteKinds,
      toleranceSeconds,
    });
    return compareMatchedMacroWindows(treatment, control);
  };
  return {
    early: build(early),
    late: build(late),
    note:
      "Both branches use the same simulation-time early/late boundaries. Work/deliveries are actual events; stock uses nearest timeline samples within tolerance and stays null with a reason when unavailable. No composite score.",
  };
}

function summarizeActionCaptureRow(id, capture) {
  if (!capture) {
    return {
      id,
      present: false,
      status: "missing_capture",
      subjectId: null,
      identityKey: null,
      visibility: null,
      framingMode: null,
      simTime: null,
    };
  }
  const evidence = capture.trackedVisibility?.subject ?? null;
  const subjectId = capture.subject?.id ?? capture.trackedVisibility?.workerId ?? null;
  if (!subjectId) {
    return {
      id,
      present: true,
      status: "missing_subject",
      subjectId: null,
      identityKey: null,
      visibility: evidence?.visibility ?? null,
      framingMode: capture.framing?.mode ?? null,
      simTime: round(capture.simTime, 3),
    };
  }
  const visibility = evidence?.visibility ?? "missing";
  const framingMode = capture.framing?.mode ?? "unknown";
  const status =
    visibility !== "clear"
      ? `subject_${visibility}`
      : framingMode !== "focused"
        ? "not_focused"
        : capture.screenshot?.hudHiddenVerified !== true
          ? "hud_not_hidden"
          : "clear_focused";
  const worker = capture.trackedWorker?.worker ?? null;
  return {
    id,
    present: true,
    status,
    subjectId,
    identityKey: capture.subject?.identityKey ?? evidence?.identity?.key ?? null,
    visibility,
    framingMode,
    simTime: round(capture.simTime, 3),
    activity: worker?.activity ?? capture.trackedWorker?.activity ?? null,
    workAction: worker?.workAction ?? capture.trackedWorker?.workAction ?? null,
    cargoLabel: worker?.cargoLabel ?? capture.trackedWorker?.cargoLabel ?? null,
    siteId: capture.subject?.siteId ?? null,
    screenshotHudHiddenVerified: capture.screenshot?.hudHiddenVerified === true,
  };
}

function consequenceExpectation(id, capture) {
  const bridge = capture?.bridge ?? {};
  const screenshotOk =
    capture?.screenshot?.exists === true &&
    capture?.screenshot?.hudHiddenVerified === true &&
    capture?.screenshot?.pngSignatureOk !== false;
  let stateOk = false;
  switch (id) {
    case "bridge-open":
    case "bridge-repaired":
    case "unrelated-edit":
    case "reloaded":
      stateOk = bridge.bridgeOpen === true;
      break;
    case "bridge-damaged":
      stateOk = bridge.bridgeOpen === false && bridge.repairSitePresent === true;
      break;
    case "demolition-removed":
    case "demolition-later":
    case "demolition-reloaded":
      stateOk =
        bridge.bridgeOpen === false && bridge.repairSitePresent === false;
      break;
    default:
      stateOk = true;
  }
  return screenshotOk && stateOk;
}

function summarizeConsequenceCaptureRow(id, capture) {
  if (!capture) {
    return {
      id,
      present: false,
      status: "missing_capture",
      framed: false,
      stateExpected: null,
      hudHiddenVerified: false,
      simTime: null,
    };
  }
  const framed = consequenceExpectation(id, capture);
  const bridge = capture.bridge ?? {};
  return {
    id,
    present: true,
    status: framed ? "consequence_framed" : "consequence_not_verified",
    framed,
    stateExpected:
      id === "bridge-damaged"
        ? bridge.bridgeOpen === false && bridge.repairSitePresent === true
        : id === "demolition-removed" ||
            id === "demolition-later" ||
            id === "demolition-reloaded"
          ? bridge.bridgeOpen === false && bridge.repairSitePresent === false
          : bridge.bridgeOpen === true,
    hudHiddenVerified: capture.screenshot?.hudHiddenVerified === true,
    simTime: round(capture.simTime, 3),
  };
}

/**
 * Separates automated subject visibility, identity continuity, action framing
 * and consequence framing. It never claims human readability/comprehension.
 */
export function summarizeSubjectFraming(reportOrOptions = {}) {
  const captures = Array.isArray(reportOrOptions)
    ? reportOrOptions
    : Array.isArray(reportOrOptions.captures)
      ? reportOrOptions.captures
      : [];
  const demolitionCaptures = Array.isArray(reportOrOptions)
    ? []
    : Array.isArray(reportOrOptions.demolitionCaptures)
      ? reportOrOptions.demolitionCaptures
      : Array.isArray(reportOrOptions.demolition?.captures)
        ? reportOrOptions.demolition.captures
        : [];
  const controlCapture = Array.isArray(reportOrOptions)
    ? null
    : reportOrOptions.controlCapture ?? reportOrOptions.pairedControl?.capture ?? null;
  const all = [
    ...captures,
    ...demolitionCaptures,
    ...(controlCapture ? [controlCapture] : []),
  ].filter(Boolean);
  const byId = new Map(all.map((capture) => [capture.id, capture]));

  const actionIds = [
    "normal-work",
    "repair-travel",
    "repair-work",
    "resumed-work",
    "reloaded-resumed",
    ...(controlCapture?.id ? [controlCapture.id] : []),
  ];
  const actionCaptures = actionIds.map((id) =>
    summarizeActionCaptureRow(id, byId.get(id) ?? null)
  );
  const clearFocusedActions = actionCaptures.filter(
    (entry) => entry.status === "clear_focused"
  ).length;

  const consequenceIds = [
    "bridge-open",
    "bridge-damaged",
    "bridge-repaired",
    "unrelated-edit",
    "reloaded",
    "demolition-removed",
    "demolition-later",
    "demolition-reloaded",
  ];
  const consequenceCaptures = consequenceIds.map((id) =>
    summarizeConsequenceCaptureRow(id, byId.get(id) ?? null)
  );
  const framedConsequences = consequenceCaptures.filter(
    (entry) => entry.framed === true
  ).length;

  const trackedRows = all
    .filter(
      (capture) =>
        capture.subject?.id || capture.trackedVisibility?.workerId
    )
    .map((capture) => ({
      id: capture.id ?? null,
      subjectId:
        capture.subject?.id ?? capture.trackedVisibility?.workerId ?? null,
      identityKey:
        capture.subject?.identityKey ??
        capture.trackedVisibility?.subject?.identity?.key ??
        null,
      siteKind: capture.subject?.siteKind ?? null,
      visibility:
        capture.trackedVisibility?.subject?.visibility ?? "missing",
      simTime: round(capture.simTime, 3),
    }));
  const visibilityCounts = {
    clear: 0,
    occluded: 0,
    off_camera: 0,
    hidden: 0,
    unknown: 0,
    missing: 0,
  };
  for (const row of trackedRows) {
    if (Object.prototype.hasOwnProperty.call(visibilityCounts, row.visibility)) {
      visibilityCounts[row.visibility] += 1;
    } else {
      visibilityCounts.unknown += 1;
    }
  }
  const identityKeys = [
    ...new Set(
      trackedRows
        .map((row) => row.identityKey)
        .filter((key) => typeof key === "string" && key.length > 0)
    ),
  ].sort();
  const continuityGroup = (ids) => {
    const subjects = Object.fromEntries(
      ids.map((id) => [
        id,
        byId.get(id)?.subject?.id ?? byId.get(id)?.trackedVisibility?.workerId ?? null,
      ])
    );
    const present = ids
      .map((id) => subjects[id])
      .filter((value) => typeof value === "string" && value.length > 0);
    return {
      captureIds: ids,
      subjectIds: subjects,
      sameSubject:
        ids.every((id) => subjects[id] !== null && subjects[id] !== undefined)
          ? new Set(present).size === 1
          : null,
    };
  };
  const continuity = {
    groups: [
      continuityGroup(["repair-travel", "repair-work"]),
      continuityGroup(["normal-work", "resumed-work", "reloaded-resumed"]),
    ],
    identityKeys,
    identityKeyCount: createMetricValue(identityKeys.length, "identities"),
    subjectRows: trackedRows,
  };
  return {
    trackedCaptureCount: createMetricValue(trackedRows.length, "captures"),
    clearSubjectShare: shareMetricValue(
      visibilityCounts.clear,
      trackedRows.length,
      "no_tracked_subject_captures"
    ),
    visibilityCounts,
    continuity,
    actionFraming: {
      expectedCaptureIds: actionIds,
      clearFocusedCount: createMetricValue(clearFocusedActions, "captures"),
      clearFocusedShare: shareMetricValue(
        clearFocusedActions,
        actionCaptures.length,
        "no_action_captures_expected"
      ),
      captures: actionCaptures,
    },
    consequenceFraming: {
      expectedCaptureIds: consequenceIds,
      framedCount: createMetricValue(framedConsequences, "captures"),
      framedShare: shareMetricValue(
        framedConsequences,
        consequenceCaptures.length,
        "no_consequence_captures_expected"
      ),
      captures: consequenceCaptures,
    },
    humanReadability: "unknown",
    caveat:
      "Automated projection/occlusion, identity and framing checks do not measure human readability or comprehension; use the unlabeled clip protocol with viewers.",
  };
}

export function createUnmeasuredViewerComprehension() {
  return {
    protocolId: UNLABELED_CLIP_PROTOCOL.id,
    status: "not_measured",
    viewerCount: null,
    requiredViewerCount: 2,
    viewerResults: [],
    unavailableReason:
      "Human comprehension requires independent viewers watching unlabeled 1x HUD-hidden clips; the automated harness cannot infer understanding.",
  };
}
