/**
 * Reusable live visual-evidence helpers for `/village`.
 *
 * Pure TypeScript with zero Three.js, DOM or Node imports so the live scene,
 * hermetic tests and `scripts/village-visual-proof.mjs` share the same
 * visibility classification, identity collection and strict validation.
 *
 * A projected point is never treated as proof of visibility: occlusion is
 * explicit (`clear | occluded | unknown`) and a missing projection/occlusion
 * probe stays `unknown`. Recognition itself is always reported as unknown.
 */

export type LiveEvidenceOcclusion = "clear" | "occluded" | "unknown";

export type LiveEvidenceVisibilityStatus =
  | "clear"
  | "occluded"
  | "off_camera"
  | "hidden"
  | "unknown";

export interface LiveEvidenceVec3 {
  x: number;
  y: number;
  z: number;
}

export interface LiveEvidenceNdc {
  x: number;
  y: number;
  z: number;
}

export interface LiveEvidenceViewport {
  width: number;
  height: number;
}

export interface LiveEvidenceIdentity {
  key: string;
  kind: string;
  simAgentId?: string | null;
  critterId?: number | null;
  name?: string | null;
  species?: string | null;
  role?: string | null;
  roles?: string[];
  sites?: string[];
}

/** Compact resident record exposed by on-demand village inspection. */
export interface LiveEvidenceObservationResidentInput {
  id?: string | null;
  name?: string | null;
  species?: string | null;
  activity?: string | null;
  moving?: boolean;
  workSiteId?: string | null;
  workAction?: string | null;
  waiting?: boolean;
  onBridge?: boolean;
}

/** Compact work-site record exposed by on-demand village inspection. */
export interface LiveEvidenceObservationWorkSiteInput {
  id?: string | null;
  kind?: string | null;
  label?: string | null;
  active?: boolean;
  waiting?: boolean;
  progress?: number | null;
  workerIds?: readonly string[] | null;
  blockedReason?: string | null;
}

/** Compact project-opportunity record exposed by on-demand inspection. */
export interface LiveEvidenceObservationOpportunityInput {
  kind?: string | null;
  siteId?: string | null;
  placementId?: string | null;
  label?: string | null;
  progress?: number | null;
  active?: boolean;
  completed?: boolean;
  workerIds?: readonly string[] | null;
}

export interface LiveEvidenceCamera {
  focus: string;
  position: LiveEvidenceVec3;
  target: LiveEvidenceVec3;
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
  viewport: LiveEvidenceViewport;
  viewOffsetY: number;
}

export interface LiveSceneVisibilityInspection {
  camera: LiveEvidenceCamera;
  subjects: LiveSubjectVisibilityEvidence[];
}

export interface LiveSubjectVisibilityInput {
  id: string;
  kind: string;
  label?: string | null;
  identity?: LiveEvidenceIdentity | null;
  worldPosition: LiveEvidenceVec3 | null | undefined;
  cameraPosition: LiveEvidenceVec3 | null | undefined;
  ndc: LiveEvidenceNdc | null | undefined;
  viewport: LiveEvidenceViewport;
  subjectVisible?: boolean;
  inFront?: boolean;
  occlusion?: LiveEvidenceOcclusion | null;
  occluder?: string | null;
  occlusionReason?: string | null;
}

export interface LiveSubjectVisibilityEvidence {
  id: string;
  kind: string;
  label: string | null;
  identity: LiveEvidenceIdentity | null;
  worldPosition: LiveEvidenceVec3 | null;
  cameraPosition: LiveEvidenceVec3 | null;
  ndc: LiveEvidenceNdc | null;
  screen: { x: number; y: number } | null;
  distance: number | null;
  inFront: boolean;
  onScreen: boolean;
  subjectVisible: boolean;
  occlusion: LiveEvidenceOcclusion;
  occluder: string | null;
  visibility: LiveEvidenceVisibilityStatus;
  visible: boolean;
  recognizable: "unknown";
  reason: string | null;
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function isFiniteVec3(value: unknown): value is LiveEvidenceVec3 {
  if (!value || typeof value !== "object") return false;
  const point = value as Record<string, unknown>;
  return (
    isFiniteNumber(point.x) &&
    isFiniteNumber(point.y) &&
    isFiniteNumber(point.z)
  );
}

function copyVec3(value: LiveEvidenceVec3 | null | undefined): LiveEvidenceVec3 | null {
  if (!isFiniteVec3(value)) return null;
  return { x: value.x, y: value.y, z: value.z };
}

function copyNdc(
  value: LiveEvidenceNdc | null | undefined
): LiveEvidenceNdc | null {
  if (!isFiniteVec3(value)) return null;
  return { x: value.x, y: value.y, z: value.z };
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const entries: string[] = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.length > 0) entries.push(entry);
  }
  return entries;
}

function normalizeViewport(
  viewport: LiveEvidenceViewport | null | undefined
): LiveEvidenceViewport {
  const width =
    viewport && isFiniteNumber(viewport.width) && viewport.width > 0
      ? viewport.width
      : 1;
  const height =
    viewport && isFiniteNumber(viewport.height) && viewport.height > 0
      ? viewport.height
      : 1;
  return { width, height };
}

/**
 * Classifies actual camera evidence for one subject. Only an on-screen,
 * visible subject with a clear occlusion probe is marked visible; off-camera,
 * hidden and unprobed subjects keep occlusion `unknown` instead of pretending
 * projection equals visibility.
 */
export function classifyLiveVisibility(
  input: LiveSubjectVisibilityInput
): LiveSubjectVisibilityEvidence {
  const viewport = normalizeViewport(input.viewport);
  const worldPosition = copyVec3(input.worldPosition);
  const cameraPosition = copyVec3(input.cameraPosition);
  const ndc = copyNdc(input.ndc);
  const subjectVisible = input.subjectVisible !== false;
  const rawOcclusion: LiveEvidenceOcclusion =
    input.occlusion === "clear" || input.occlusion === "occluded"
      ? input.occlusion
      : "unknown";
  const occluder =
    typeof input.occluder === "string" && input.occluder.length > 0
      ? input.occluder
      : null;
  const suppliedReason =
    typeof input.occlusionReason === "string" &&
    input.occlusionReason.length > 0
      ? input.occlusionReason
      : null;

  const hasProjection = Boolean(worldPosition && cameraPosition && ndc);
  const inRange = hasProjection
    ? ndc!.x >= -1 &&
      ndc!.x <= 1 &&
      ndc!.y >= -1 &&
      ndc!.y <= 1 &&
      ndc!.z >= -1 &&
      ndc!.z <= 1
    : false;
  const inFront = hasProjection
    ? typeof input.inFront === "boolean"
      ? input.inFront
      : ndc!.z >= -1
    : false;
  const onScreen = hasProjection && inFront && inRange;
  const screen = ndc
    ? {
        x: (ndc.x * 0.5 + 0.5) * viewport.width,
        y: (1 - (ndc.y * 0.5 + 0.5)) * viewport.height,
      }
    : null;
  const distance =
    worldPosition && cameraPosition
      ? Math.hypot(
          worldPosition.x - cameraPosition.x,
          worldPosition.y - cameraPosition.y,
          worldPosition.z - cameraPosition.z
        )
      : null;

  let visibility: LiveEvidenceVisibilityStatus = "unknown";
  let occlusion: LiveEvidenceOcclusion = "unknown";
  let reason: string | null = null;

  if (!worldPosition) {
    visibility = "unknown";
    reason = "missing subject world position";
  } else if (!cameraPosition) {
    visibility = "unknown";
    reason = "missing camera position";
  } else if (!ndc) {
    visibility = "unknown";
    reason = "missing camera projection";
  } else if (!subjectVisible) {
    visibility = "hidden";
    reason = "subject hidden";
  } else if (!inFront) {
    visibility = "off_camera";
    reason = "behind camera";
  } else if (!onScreen) {
    visibility = "off_camera";
    reason = "outside viewport";
  } else if (rawOcclusion === "clear") {
    visibility = "clear";
    occlusion = "clear";
    reason = null;
  } else if (rawOcclusion === "occluded") {
    visibility = "occluded";
    occlusion = "occluded";
    reason =
      suppliedReason ??
      (occluder ? `occluded by ${occluder}` : "occlusion detected");
  } else {
    visibility = "unknown";
    occlusion = "unknown";
    reason = suppliedReason ?? "occlusion probe unavailable";
  }

  return {
    id: input.id,
    kind: input.kind,
    label: input.label ?? null,
    identity: input.identity ?? null,
    worldPosition,
    cameraPosition,
    ndc,
    screen,
    distance,
    inFront,
    onScreen,
    subjectVisible,
    occlusion,
    occluder,
    visibility,
    visible: visibility === "clear",
    recognizable: "unknown",
    reason,
  };
}

export interface LiveVisibilitySummary {
  total: number;
  clear: number;
  occluded: number;
  offCamera: number;
  hidden: number;
  unknown: number;
  occlusionUnknown: number;
}

/** Counts visibility evidence buckets without conflating unknown occlusion. */
export function summarizeLiveVisibility(
  subjects: readonly LiveSubjectVisibilityEvidence[]
): LiveVisibilitySummary {
  const summary: LiveVisibilitySummary = {
    total: subjects.length,
    clear: 0,
    occluded: 0,
    offCamera: 0,
    hidden: 0,
    unknown: 0,
    occlusionUnknown: 0,
  };
  for (const subject of subjects) {
    switch (subject.visibility) {
      case "clear":
        summary.clear += 1;
        break;
      case "occluded":
        summary.occluded += 1;
        break;
      case "off_camera":
        summary.offCamera += 1;
        break;
      case "hidden":
        summary.hidden += 1;
        break;
      default:
        summary.unknown += 1;
        break;
    }
    if (subject.occlusion === "unknown") summary.occlusionUnknown += 1;
  }
  return summary;
}

export interface LiveEvidenceInspectionLike {
  residents?: readonly LiveEvidenceObservationResidentInput[] | null;
  workSites?: readonly LiveEvidenceObservationWorkSiteInput[] | null;
  opportunities?: readonly LiveEvidenceObservationOpportunityInput[] | null;
  visibility?: {
    subjects?:
      | readonly {
          identity?: LiveEvidenceIdentity | null;
        }[]
      | null;
  } | null;
}

interface MutableIdentity extends LiveEvidenceIdentity {
  roles: string[];
  sites: string[];
}

function pushUnique(list: string[], value: string | null | undefined): void {
  if (!value) return;
  const trimmed = value.trim();
  if (!trimmed || list.includes(trimmed)) return;
  list.push(trimmed);
}

/**
 * Collects the concrete residents/props shown in a village inspection
 * snapshot, resolving IDs to names/species from `inspection.residents` and
 * deduplicating repeated sources (residents, work sites, opportunities,
 * visibility subjects).
 */
export function collectLiveEvidenceIdentities(
  inspection: LiveEvidenceInspectionLike | null | undefined
): LiveEvidenceIdentity[] {
  const identities = new Map<string, MutableIdentity>();
  const residentsById = new Map<string, LiveEvidenceObservationResidentInput>();
  for (const resident of inspection?.residents ?? []) {
    if (resident && typeof resident.id === "string" && resident.id.length > 0) {
      residentsById.set(resident.id, resident);
    }
  }

  const mergeIdentity = (
    source: LiveEvidenceIdentity | null | undefined
  ): MutableIdentity | null => {
    if (!source || typeof source.key !== "string" || !source.key.trim()) {
      return null;
    }
    const key = source.key.trim();
    const existing = identities.get(key);
    const target: MutableIdentity =
      existing ??
      ({
        key,
        kind: source.kind || "subject",
        roles: [],
        sites: [],
      } as MutableIdentity);
    if (source.kind && !existing) target.kind = source.kind;
    if (source.simAgentId && !target.simAgentId) {
      target.simAgentId = source.simAgentId;
    }
    if (source.critterId !== undefined && source.critterId !== null) {
      target.critterId = source.critterId;
    }
    if (source.name && !target.name) target.name = source.name;
    if (source.species && !target.species) target.species = source.species;
    if (source.role && !target.role) target.role = source.role;
    for (const role of source.roles ?? []) pushUnique(target.roles, role);
    for (const site of source.sites ?? []) pushUnique(target.sites, site);
    if (source.role) pushUnique(target.roles, source.role);
    if (target.simAgentId) {
      const resident = residentsById.get(target.simAgentId);
      if (resident) {
        if (!target.name && resident.name) target.name = resident.name;
        if (!target.species && resident.species) target.species = resident.species;
      }
    }
    identities.set(key, target);
    return target;
  };

  for (const subject of inspection?.visibility?.subjects ?? []) {
    if (subject?.identity) mergeIdentity(subject.identity);
  }

  for (const resident of inspection?.residents ?? []) {
    const id = stringOrNull(resident?.id);
    if (!id) continue;
    const activity = stringOrNull(resident?.activity);
    const workSiteId = stringOrNull(resident?.workSiteId);
    const workAction = stringOrNull(resident?.workAction);
    const roles: string[] = [];
    if (activity) roles.push(activity);
    if (workAction) roles.push(workAction);
    roles.push(`work:${workSiteId ?? "none"}`);
    mergeIdentity({
      key: `resident:${id}`,
      kind: "resident",
      simAgentId: id,
      name: stringOrNull(resident?.name),
      species: stringOrNull(resident?.species),
      role: workSiteId ?? activity,
      roles,
      sites: workSiteId ? [workSiteId] : [],
    });
  }

  for (const site of inspection?.workSites ?? []) {
    const siteId = stringOrNull(site?.id);
    if (!siteId) continue;
    const kind = stringOrNull(site?.kind) ?? "work";
    const workerIds = Array.isArray(site?.workerIds) ? site.workerIds : [];
    for (const workerId of workerIds) {
      const id = stringOrNull(workerId);
      if (!id) continue;
      const roles = [`workSite:${kind}`];
      if (site?.active === true) roles.push("working");
      mergeIdentity({
        key: `resident:${id}`,
        kind: "resident",
        simAgentId: id,
        roles,
        sites: [siteId],
      });
    }
  }

  for (const opportunity of inspection?.opportunities ?? []) {
    const siteId = stringOrNull(opportunity?.siteId);
    if (!siteId) continue;
    const kind = stringOrNull(opportunity?.kind) ?? "project";
    const workerIds = Array.isArray(opportunity?.workerIds)
      ? opportunity.workerIds
      : [];
    for (const workerId of workerIds) {
      const id = stringOrNull(workerId);
      if (!id) continue;
      mergeIdentity({
        key: `resident:${id}`,
        kind: "resident",
        simAgentId: id,
        roles: [`opportunity:${kind}`],
        sites: [siteId],
      });
    }
  }

  return [...identities.values()];
}

export interface LiveEvidenceObservationResident {
  id: string;
  name: string | null;
  species: string | null;
  activity: string | null;
  moving: boolean;
  workSiteId: string | null;
  workAction: string | null;
  waiting: boolean;
  onBridge: boolean;
}

export interface LiveEvidenceObservationWorkSite {
  id: string;
  kind: string | null;
  label: string | null;
  active: boolean;
  waiting: boolean;
  progress: number | null;
  workerIds: string[];
  blockedReason: string | null;
}

export interface LiveEvidenceObservationOpportunity {
  kind: string | null;
  siteId: string;
  placementId: string | null;
  label: string | null;
  progress: number | null;
  active: boolean;
  completed: boolean;
  workerIds: string[];
}

export interface LiveEvidenceObservation {
  elapsedSeconds: number | null;
  seed: number | null;
  layout: string | null;
  preset: string | null;
  simSpeed: number | null;
  bridgeOpen: boolean | null;
  residents: LiveEvidenceObservationResident[];
  deliveries: number | null;
  workSites: LiveEvidenceObservationWorkSite[];
  opportunities: LiveEvidenceObservationOpportunity[];
  traceCount: number | null;
}

export interface LiveEvidenceObservationInput {
  seed?: number | null;
  layout?: string | null;
  preset?: string | null;
  simTime?: number | null;
  simSpeed?: number | null;
  bridgeOpen?: boolean | null;
  residents?: readonly LiveEvidenceObservationResidentInput[] | null;
  deliveries?: number | null;
  workSites?: readonly LiveEvidenceObservationWorkSiteInput[] | null;
  opportunities?: readonly LiveEvidenceObservationOpportunityInput[] | null;
  trace?: readonly unknown[] | null;
  observation?: {
    timeSeconds?: number | null;
    residents?: readonly LiveEvidenceObservationResidentInput[] | null;
    deliveries?: number | null;
    workSites?: readonly LiveEvidenceObservationWorkSiteInput[] | null;
    opportunities?: readonly LiveEvidenceObservationOpportunityInput[] | null;
    graph?: {
      bridgeOpen?: boolean | null;
    } | null;
  } | null;
}

function normalizeObservedResident(
  raw: unknown
): LiveEvidenceObservationResident | null {
  if (!isRecord(raw)) return null;
  const id = stringOrNull(raw.id);
  if (!id) return null;
  return {
    id,
    name: stringOrNull(raw.name),
    species: stringOrNull(raw.species),
    activity: stringOrNull(raw.activity),
    moving: raw.moving === true,
    workSiteId: stringOrNull(raw.workSiteId),
    workAction: stringOrNull(raw.workAction),
    waiting: raw.waiting === true,
    onBridge: raw.onBridge === true,
  };
}

function normalizeObservedWorkSite(
  raw: unknown
): LiveEvidenceObservationWorkSite | null {
  if (!isRecord(raw)) return null;
  const id = stringOrNull(raw.id);
  if (!id) return null;
  return {
    id,
    kind: stringOrNull(raw.kind),
    label: stringOrNull(raw.label),
    active: raw.active === true,
    waiting: raw.waiting === true,
    progress: isFiniteNumber(raw.progress) ? raw.progress : null,
    workerIds: stringArray(raw.workerIds),
    blockedReason: stringOrNull(raw.blockedReason),
  };
}

function normalizeObservedOpportunity(
  raw: unknown
): LiveEvidenceObservationOpportunity | null {
  if (!isRecord(raw)) return null;
  const siteId = stringOrNull(raw.siteId) ?? stringOrNull(raw.id);
  if (!siteId) return null;
  return {
    kind: stringOrNull(raw.kind),
    siteId,
    placementId: stringOrNull(raw.placementId),
    label: stringOrNull(raw.label),
    progress: isFiniteNumber(raw.progress) ? raw.progress : null,
    active: raw.active === true,
    completed: raw.completed === true,
    workerIds: stringArray(raw.workerIds),
  };
}

function normalizeObservationList<T>(
  raw: unknown,
  normalize: (entry: unknown) => T | null
): T[] {
  if (!Array.isArray(raw)) return [];
  const list: T[] = [];
  for (const entry of raw) {
    const value = normalize(entry);
    if (value) list.push(value);
  }
  return list;
}

/** Compact, JSON-safe observation tying a capture to the live village state. */
export function summarizeLiveEvidenceObservation(
  inspection: LiveEvidenceObservationInput | null | undefined
): LiveEvidenceObservation {
  const nested = inspection?.observation ?? null;
  const residentsRaw = Array.isArray(inspection?.residents)
    ? inspection.residents
    : nested?.residents;
  const workSitesRaw = Array.isArray(inspection?.workSites)
    ? inspection.workSites
    : nested?.workSites;
  const opportunitiesRaw = Array.isArray(inspection?.opportunities)
    ? inspection.opportunities
    : nested?.opportunities;
  const elapsedSeconds = isFiniteNumber(inspection?.simTime)
    ? inspection!.simTime!
    : isFiniteNumber(nested?.timeSeconds)
      ? nested!.timeSeconds!
      : null;
  const deliveries = isFiniteNumber(inspection?.deliveries)
    ? inspection!.deliveries!
    : isFiniteNumber(nested?.deliveries)
      ? nested!.deliveries!
      : null;
  const bridgeOpen =
    typeof inspection?.bridgeOpen === "boolean"
      ? inspection.bridgeOpen
      : typeof nested?.graph?.bridgeOpen === "boolean"
        ? nested.graph.bridgeOpen
        : null;
  return {
    elapsedSeconds,
    seed: isFiniteNumber(inspection?.seed) ? inspection!.seed! : null,
    layout: stringOrNull(inspection?.layout),
    preset: stringOrNull(inspection?.preset),
    simSpeed: isFiniteNumber(inspection?.simSpeed)
      ? inspection!.simSpeed!
      : null,
    bridgeOpen,
    residents: normalizeObservationList(
      residentsRaw,
      normalizeObservedResident
    ),
    deliveries,
    workSites: normalizeObservationList(
      workSitesRaw,
      normalizeObservedWorkSite
    ),
    opportunities: normalizeObservationList(
      opportunitiesRaw,
      normalizeObservedOpportunity
    ),
    traceCount: Array.isArray(inspection?.trace)
      ? inspection!.trace!.length
      : null,
  };
}

export interface LiveVisualProofScreenshotEvidence {
  file: string;
  bytes: number;
  exists: boolean;
  width: number;
  height: number;
  hudHidden: boolean;
  hudHiddenVerified: boolean;
  pngSignatureOk: boolean;
}

export interface LiveVisualProofPerformanceEvidence {
  perf: unknown;
  renderer: unknown;
  quality: unknown;
  frameTiming: unknown;
}

export interface LiveVisualProofCaptureEvidence {
  id: string;
  label: string;
  view: string;
  milestone: string;
  simTime: number;
  wallMs: number;
  preset: string | null;
  simSpeed: number | null;
  camera: LiveEvidenceCamera | null;
  identities: LiveEvidenceIdentity[];
  visibility: LiveSubjectVisibilityEvidence[];
  visibilitySummary: LiveVisibilitySummary;
  observation: LiveEvidenceObservation | Record<string, unknown> | null;
  performance: LiveVisualProofPerformanceEvidence | null;
  screenshot: LiveVisualProofScreenshotEvidence | null;
  trace: unknown[];
  traceCount: number;
}

export interface LiveVisualProofReport {
  generatedAt: string;
  url: string;
  viewport: LiveEvidenceViewport;
  preset: string | null;
  renderer: unknown;
  traceEnabled: boolean;
  captures: LiveVisualProofCaptureEvidence[];
  trace: unknown[];
  consoleErrors: string[];
  pageErrors: string[];
  skippedReasons?: string[];
}

export interface LiveVisualProofValidationOptions {
  expectedCaptureIds?: readonly string[];
  requireTrace?: boolean;
  requireVisibleSubject?: boolean;
  requireZeroErrors?: boolean;
  /** Require frameTiming evidence; village captures use the perf snapshot. */
  requireFrameTiming?: boolean;
  /** Require quality stats; village captures omit them. */
  requireQuality?: boolean;
}

export interface LiveVisualProofValidationResult {
  ok: boolean;
  failures: string[];
  captureFailures: Record<string, string[]>;
}

const VALID_VISIBILITY: ReadonlySet<string> = new Set([
  "clear",
  "occluded",
  "off_camera",
  "hidden",
  "unknown",
]);

const VALID_OCCLUSION: ReadonlySet<string> = new Set([
  "clear",
  "occluded",
  "unknown",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateCaptureTrace(
  capture: Record<string, unknown>,
  problems: string[]
): void {
  const trace = capture.trace;
  if (!Array.isArray(trace) || trace.length === 0) return;
  const events: Array<Record<string, unknown>> = [];
  for (let index = 0; index < trace.length; index += 1) {
    const event = trace[index];
    if (!isRecord(event)) {
      problems.push(`trace event #${index} is not an object`);
      continue;
    }
    const id = event.id;
    if (typeof id !== "string" || id.length === 0) {
      problems.push(`trace event #${index} missing id`);
    }
    if (typeof event.kind !== "string" || event.kind.length === 0) {
      problems.push(`trace event #${index} missing kind`);
    }
    const at = isFiniteNumber(event.time)
      ? event.time
      : isFiniteNumber(event.at)
        ? event.at
        : null;
    if (at === null || at < 0) {
      problems.push(`trace event #${index} has invalid timestamp`);
    }
    events.push(event);
  }
  if (events.length === 0) return;

  const eventTime = (event: Record<string, unknown>): number | null =>
    isFiniteNumber(event.time)
      ? event.time
      : isFiniteNumber(event.at)
        ? event.at
        : null;
  const eventActorId = (event: Record<string, unknown>): string | null => {
    if (typeof event.actorId === "string" && event.actorId.length > 0) {
      return event.actorId;
    }
    if (typeof event.residentId === "string" && event.residentId.length > 0) {
      return event.residentId;
    }
    if (typeof event.subjectId === "string" && event.subjectId.length > 0) {
      return event.subjectId;
    }
    return null;
  };
  const eventSiteId = (event: Record<string, unknown>): string | null =>
    typeof event.siteId === "string" && event.siteId.length > 0
      ? event.siteId
      : null;

  const simTime = isFiniteNumber(capture.simTime) ? capture.simTime : null;
  const residentIds = new Set<string>();
  if (Array.isArray(capture.identities)) {
    for (const identity of capture.identities) {
      if (!isRecord(identity)) continue;
      if (typeof identity.simAgentId === "string" && identity.simAgentId) {
        residentIds.add(identity.simAgentId);
      }
    }
  }
  const observation = isRecord(capture.observation)
    ? capture.observation
    : null;
  if (Array.isArray(observation?.residents)) {
    for (const resident of observation.residents) {
      if (!isRecord(resident)) continue;
      if (typeof resident.id === "string" && resident.id) {
        residentIds.add(resident.id);
      }
    }
  }
  const capturedSites: Array<{
    kind: string;
    id: string;
    workerIds: string[];
  }> = [];
  const collectSites = (
    rawSites: unknown,
    kind: string,
    idKey: "id" | "siteId"
  ): void => {
    if (!Array.isArray(rawSites)) return;
    for (const site of rawSites) {
      if (!isRecord(site)) continue;
      const siteId =
        typeof site[idKey] === "string" && (site[idKey] as string).length > 0
          ? (site[idKey] as string)
          : null;
      if (!siteId) continue;
      const workerIds = stringArray(site.workerIds);
      for (const workerId of workerIds) residentIds.add(workerId);
      if (workerIds.length > 0) {
        capturedSites.push({ kind, id: siteId, workerIds });
      }
    }
  };
  collectSites(observation?.workSites, "work site", "id");
  collectSites(observation?.opportunities, "opportunity", "siteId");

  if (residentIds.size === 0) {
    problems.push("trace evidence cannot be matched to a captured resident");
    return;
  }
  const residentEvents = events.filter((event) => {
    const actorId = eventActorId(event);
    if (!actorId || !residentIds.has(actorId)) return false;
    const at = eventTime(event);
    if (simTime !== null && at !== null && at > simTime + 0.05) {
      return false;
    }
    return true;
  });
  if (residentEvents.length === 0) {
    problems.push(
      "trace evidence has no resident event matching captured residents"
    );
    return;
  }

  for (const site of capturedSites) {
    const matched = residentEvents.some((event) => {
      const actorId = eventActorId(event);
      if (!actorId || !site.workerIds.includes(actorId)) return false;
      if (eventSiteId(event) !== site.id) return false;
      if (typeof event.kind === "string") {
        if (
          event.kind === "resident_departed" ||
          event.kind === "resident_interrupted"
        ) {
          return false;
        }
      }
      return true;
    });
    if (!matched) {
      problems.push(
        `trace evidence has no ${site.kind} event matching captured site ${site.id}`
      );
    }
  }
}

function validateVisibilityEntry(
  entry: unknown
): string | null {
  if (!isRecord(entry)) return "visibility entry is not an object";
  const id = typeof entry.id === "string" && entry.id ? entry.id : "?";
  if (typeof entry.id !== "string" || entry.id.length === 0) {
    return "visibility entry missing id";
  }
  if (
    typeof entry.visibility !== "string" ||
    !VALID_VISIBILITY.has(entry.visibility)
  ) {
    return `${id}: invalid visibility ${String(entry.visibility)}`;
  }
  if (
    typeof entry.occlusion !== "string" ||
    !VALID_OCCLUSION.has(entry.occlusion)
  ) {
    return `${id}: invalid occlusion ${String(entry.occlusion)}`;
  }
  if (typeof entry.visible !== "boolean") {
    return `${id}: visible must be boolean`;
  }
  if (entry.visible !== (entry.visibility === "clear")) {
    return `${id}: visible flag contradicts visibility`;
  }
  if (typeof entry.onScreen === "boolean" && entry.onScreen === false) {
    if (entry.visibility === "clear" || entry.visibility === "occluded") {
      return `${id}: off-screen subject cannot be clear/occluded`;
    }
  }
  if (entry.visibility === "clear") {
    if (
      entry.occlusion !== "clear" ||
      entry.onScreen !== true ||
      entry.subjectVisible !== true
    ) {
      return `${id}: clear visibility requires on-screen visible subject and clear occlusion`;
    }
  }
  if (entry.visibility === "occluded") {
    if (entry.occlusion !== "occluded" || entry.visible !== false) {
      return `${id}: occluded visibility requires occluded occlusion and visible=false`;
    }
  }
  if (
    entry.visibility === "unknown" ||
    entry.visibility === "off_camera" ||
    entry.visibility === "hidden"
  ) {
    if (entry.occlusion !== "unknown") {
      return `${id}: ${entry.visibility} subject must report unknown occlusion`;
    }
    if (entry.visibility === "off_camera" && entry.onScreen === true) {
      return `${id}: off_camera classification contradicts onScreen`;
    }
    if (entry.visibility === "hidden" && entry.subjectVisible === true) {
      return `${id}: hidden classification contradicts subjectVisible`;
    }
  }
  if (entry.occlusion === "clear" && entry.visibility !== "clear") {
    return `${id}: clear occlusion without visible classification`;
  }
  if (entry.occlusion === "occluded" && entry.visibility !== "occluded") {
    return `${id}: occluded occlusion without occluded classification`;
  }
  return null;
}

/**
 * Strict evidence validation used by the live proof script and tests. Fails on
 * missing screenshots/HUD-hide proof, camera state, identities, visibility,
 * performance, simulation trace, expected milestones, or page/console errors.
 */
export function validateLiveVisualProofReport(
  report: LiveVisualProofReport | null | undefined,
  options: LiveVisualProofValidationOptions = {}
): LiveVisualProofValidationResult {
  const failures: string[] = [];
  const captureFailures: Record<string, string[]> = {};
  const requireTrace = options.requireTrace !== false;
  const requireZeroErrors = options.requireZeroErrors !== false;
  if (!isRecord(report)) {
    return {
      ok: false,
      failures: ["report is missing"],
      captureFailures,
    };
  }
  const captures = Array.isArray(report.captures) ? report.captures : [];
  if (captures.length === 0) failures.push("no captures recorded");
  if (options.expectedCaptureIds && options.expectedCaptureIds.length > 0) {
    const seen = new Set(
      captures
        .map((capture) => (isRecord(capture) ? capture.id : null))
        .filter((id): id is string => typeof id === "string")
    );
    for (const expected of options.expectedCaptureIds) {
      if (!seen.has(expected)) {
        failures.push(`missing expected capture: ${expected}`);
      }
    }
  }
  if (requireTrace) {
    if (report.traceEnabled !== true) {
      failures.push("simulator trace was not enabled");
    }
    if (!Array.isArray(report.trace) || report.trace.length === 0) {
      failures.push("missing simulator trace evidence");
    }
  }
  if (requireZeroErrors) {
    if (Array.isArray(report.consoleErrors)) {
      for (const error of report.consoleErrors) {
        failures.push(`console error: ${String(error)}`);
      }
    }
    if (Array.isArray(report.pageErrors)) {
      for (const error of report.pageErrors) {
        failures.push(`page error: ${String(error)}`);
      }
    }
  }
  const seenIds = new Set<string>();
  const seenViewMilestones = new Set<string>();
  for (let index = 0; index < captures.length; index += 1) {
    const raw = captures[index];
    const problems: string[] = [];
    if (!isRecord(raw)) {
      problems.push("capture is not an object");
      captureFailures[`#${index}`] = problems;
      failures.push(`capture #${index}: capture is not an object`);
      continue;
    }
    const id =
      typeof raw.id === "string" && raw.id.length > 0 ? raw.id : `#${index}`;
    if (typeof raw.id !== "string" || raw.id.length === 0) {
      problems.push("missing capture id");
    } else if (seenIds.has(raw.id)) {
      problems.push(`duplicate capture id: ${raw.id}`);
    } else {
      seenIds.add(raw.id);
    }
    if (typeof raw.label !== "string" || raw.label.length === 0) {
      problems.push("missing capture label");
    }
    if (typeof raw.view !== "string" || raw.view.length === 0) {
      problems.push("missing capture view");
    }
    if (typeof raw.milestone !== "string" || raw.milestone.length === 0) {
      problems.push("missing capture milestone");
    }
    if (
      typeof raw.view === "string" &&
      raw.view.length > 0 &&
      typeof raw.milestone === "string" &&
      raw.milestone.length > 0
    ) {
      const viewMilestone = `${raw.view}:${raw.milestone}`;
      if (seenViewMilestones.has(viewMilestone)) {
        problems.push(`duplicate view/milestone capture: ${viewMilestone}`);
      } else {
        seenViewMilestones.add(viewMilestone);
      }
    }
    if (!isFiniteNumber(raw.simTime) || raw.simTime < 0) {
      problems.push("missing/invalid simTime");
    }
    if (!isFiniteNumber(raw.wallMs) || raw.wallMs < 0) {
      problems.push("missing/invalid wallMs");
    }

    // Camera evidence
    if (!isRecord(raw.camera)) {
      problems.push("missing camera evidence");
    } else {
      const camera = raw.camera;
      if (
        typeof camera.focus !== "string" ||
        camera.focus.length === 0
      ) {
        problems.push("missing camera focus");
      } else if (
        typeof raw.view === "string" &&
        raw.view !== "gameplay" &&
        camera.focus !== raw.view
      ) {
        problems.push(
          `camera focus ${camera.focus} does not match view ${raw.view}`
        );
      }
      if (!isFiniteVec3(camera.position) || !isFiniteVec3(camera.target)) {
        problems.push("camera position/target incomplete");
      }
      if (!isFiniteNumber(camera.fov) || camera.fov <= 0) {
        problems.push("camera fov missing");
      }
      if (
        !isRecord(camera.viewport) ||
        !isFiniteNumber(camera.viewport.width) ||
        !isFiniteNumber(camera.viewport.height) ||
        camera.viewport.width <= 0 ||
        camera.viewport.height <= 0
      ) {
        problems.push("camera viewport missing");
      }
    }

    // Screenshot + HUD-hidden proof
    if (!isRecord(raw.screenshot)) {
      problems.push("missing screenshot evidence");
    } else {
      const shot = raw.screenshot;
      if (typeof shot.file !== "string" || shot.file.length === 0) {
        problems.push("missing screenshot file");
      }
      if (shot.exists !== true) problems.push("screenshot file missing");
      if (!isFiniteNumber(shot.bytes) || shot.bytes <= 0) {
        problems.push("screenshot is empty");
      }
      if (shot.hudHidden !== true) problems.push("screenshot HUD was not hidden");
      if (shot.hudHiddenVerified !== true) {
        problems.push("HUD-hidden state was not verified");
      }
      if (shot.pngSignatureOk !== true) {
        problems.push("screenshot is not a PNG");
      }
      if (
        !isFiniteNumber(shot.width) ||
        !isFiniteNumber(shot.height) ||
        shot.width <= 0 ||
        shot.height <= 0
      ) {
        problems.push("screenshot dimensions missing");
      }
    }

    // Identity evidence
    if (!Array.isArray(raw.identities) || raw.identities.length === 0) {
      problems.push("missing identity evidence");
    } else {
      let hasIdentifier = false;
      for (const identity of raw.identities) {
        if (!isRecord(identity)) {
          problems.push("identity entry is not an object");
          continue;
        }
        if (typeof identity.key !== "string" || identity.key.length === 0) {
          problems.push("identity missing key");
        }
        if (typeof identity.kind !== "string" || identity.kind.length === 0) {
          problems.push("identity missing kind");
        }
        const simAgentId =
          typeof identity.simAgentId === "string" && identity.simAgentId.length > 0;
        const critterId = isFiniteNumber(identity.critterId);
        const name =
          typeof identity.name === "string" && identity.name.length > 0;
        if (simAgentId || critterId || name) hasIdentifier = true;
      }
      if (!hasIdentifier) {
        problems.push("identity evidence lacks resident identifiers");
      }
    }

    // Camera visibility evidence
    if (!Array.isArray(raw.visibility) || raw.visibility.length === 0) {
      problems.push("missing camera visibility evidence");
    } else {
      for (const entry of raw.visibility) {
        const issue = validateVisibilityEntry(entry);
        if (issue) problems.push(issue);
      }
      if (
        options.requireVisibleSubject === true &&
        !raw.visibility.some(
          (entry) => isRecord(entry) && entry.visibility === "clear"
        )
      ) {
        problems.push("no unobstructed subject visible to camera");
      }
    }

    // Performance evidence
    if (!isRecord(raw.performance)) {
      problems.push("missing performance evidence");
    } else {
      const performance = raw.performance;
      if (!isRecord(performance.perf)) problems.push("missing perf snapshot");
      if (!isRecord(performance.renderer)) {
        problems.push("missing renderer stats");
      }
      if (
        options.requireFrameTiming !== false &&
        !isRecord(performance.frameTiming)
      ) {
        problems.push("missing frame timing");
      }
      if (options.requireQuality !== false && !isRecord(performance.quality)) {
        problems.push("missing quality stats");
      }
    }

    // Observation evidence
    if (!isRecord(raw.observation) || Object.keys(raw.observation).length === 0) {
      problems.push("missing milestone observation");
    }

    // Trace evidence
    if (requireTrace) {
      if (!Array.isArray(raw.trace) || raw.trace.length === 0) {
        problems.push("missing per-capture trace evidence");
      } else {
        validateCaptureTrace(raw, problems);
      }
      if (!isFiniteNumber(raw.traceCount) || raw.traceCount <= 0) {
        problems.push("missing trace count");
      }
    }

    if (problems.length > 0) {
      captureFailures[id] = problems;
      for (const problem of problems) {
        failures.push(`${id}: ${problem}`);
      }
    }
  }
  return {
    ok: failures.length === 0,
    failures,
    captureFailures,
  };
}
