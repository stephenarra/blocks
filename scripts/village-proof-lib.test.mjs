import assert from "node:assert/strict";
import { test } from "node:test";

import {
  VILLAGE_PROOF_KIND,
  VILLAGE_PROOF_VERSION,
  VILLAGE_STORAGE_KEY,
  UNLABELED_CLIP_PROTOCOL,
  bridgeDiagnostics,
  buildCreditSnapshot,
  buildMatchedMacroWindows,
  categorizeEventKind,
  classifyCreditDeltas,
  collectSiteKinds,
  compareSiteShareGroups,
  createMetricValue,
  createUnmeasuredViewerComprehension,
  diffCredit,
  differenceMetricValue,
  gridCellWorld,
  layoutFingerprintFromSample,
  normalizeSample,
  placementAtCell,
  projectWorldToScreen,
  resolveBridgeCell,
  resolveBridgeSiteId,
  selectRepairWorker,
  selectResumedWorker,
  selectStoreCell,
  selectTrackedVisibility,
  selectTrackedWorker,
  selectUnrelatedPlaceCell,
  selectUnrelatedPlaceCells,
  summarizeAdaptationEvents,
  summarizeEventSiteActivity,
  summarizeEventWindow,
  summarizeRepairTrace,
  summarizeVillageTrace,
  villageStorageKeyForLayout,
  summarizeSubjectFraming,
  validateVillageProofReport,
} from "./village-proof-lib.mjs";

const CAMERA = {
  focus: "overview",
  position: { x: 10.226797492240705, y: 13.380354530457844, z: 14.72507139824069 },
  target: { x: 0, y: 0, z: 0.4 },
  yaw: 0.62,
  pitch: 0.65,
  distance: 22.109476359080464,
  fov: 38,
  viewport: { width: 1280, height: 800 },
  viewOffsetY: 22,
};

function sampleCore(overrides = {}) {
  return {
    schemaVersion: 1,
    seed: 42,
    tick: 250,
    elapsedSeconds: 5,
    fixedStepSeconds: 0.02,
    graphVersion: 1,
    environmentRevision: 1,
    pendingCompletions: [],
    graph: {
      nodes: [
        "cell:6,16",
        "cell:10,15",
        "cell:11,15",
        "cell:13,14",
        "cell:16,6",
        "cell:20,20",
      ],
      edges: [
        { id: "edge:cell:6,16~cell:11,15", kind: "path", from: "cell:6,16", to: "cell:11,15", passable: true },
        { id: "edge:bridge:10,15", kind: "bridge", from: "cell:11,15", to: "cell:9,15", passable: true },
      ],
    },
    sites: [
      {
        id: "garden:6,16",
        kind: "garden",
        nodeIds: ["cell:6,16"],
        rule: { type: "produce", workSeconds: 4, inputs: {}, outputs: { food: 1 } },
        progressSeconds: 1.2,
        completed: 2,
        workerId: "resident-fern",
        passable: null,
      },
      {
        id: "bridge:10,15",
        kind: "bridge",
        nodeIds: ["cell:11,15", "cell:9,15"],
        rule: { type: "repair_edge", workSeconds: 6, edgeId: "edge:bridge:10,15", inputs: { materials: 1 } },
        progressSeconds: 0,
        completed: 1,
        workerId: null,
        passable: true,
      },
    ],
    stores: [{ siteId: "store:13,14", nodeId: "cell:13,14", cargo: { food: 2, materials: 2 }, committed: {}, available: { food: 2, materials: 2 } }],
    residents: [
      {
        id: "resident-fern",
        name: "Fern",
        nodeId: "cell:6,16",
        carried: {},
        hunger: 0.2,
        task: { kind: "work", siteId: "garden:6,16", phase: "working", workNodeId: "cell:6,16", inputCommitmentIds: [] },
        travel: null,
      },
      {
        id: "resident-elowen",
        name: "Elowen",
        nodeId: "cell:11,15",
        carried: { materials: 1 },
        hunger: 0.2,
        task: { kind: "work", siteId: "bridge:10,15", phase: "working", workNodeId: "cell:11,15", inputCommitmentIds: ["commitment:1"] },
        travel: null,
      },
    ],
    ledger: {
      initialStored: { food: 2, materials: 2 },
      produced: { food: 2 },
      delivered: { food: 1 },
      withdrawn: { materials: 1 },
      consumed: { materials: 1 },
      lost: {},
    },
    totals: { stored: { food: 3, materials: 1 }, carried: { materials: 1 }, committed: {}, available: { food: 3, materials: 1 } },
    lastEventId: "evt:250:0",
    ...overrides,
  };
}

function villageSample(overrides = {}) {
  const { core: coreOverrides, ...top } = overrides;
  return normalizeSample({
    mode: "village",
    wallMs: 1000,
    simTime: 5,
    simSpeed: 1,
    seed: 42,
    preset: "cliffside-harbor",
    tool: "crossing",
    bridgeOpen: true,
    bridgeCell: { x: 10, z: 15 },
    bridges: [{ id: "bridge:10,15", cells: [{ x: 10, z: 15 }], open: true }],
    graph: {
      bridgeOpen: true,
      connected: true,
      nodes: 201,
      edges: 314,
      summary: "201 nodes · 314 edges · 1/1 bridges open",
      bridges: [{ id: "bridge:10,15", cells: [{ x: 10, z: 15 }], open: true }],
    },
    residents: [
      { id: "resident-fern", name: "Fern", species: "otter", x: 6, z: 16, activity: "working", workSiteId: "garden:6,16", workAction: "garden", workProgress: 0.3, waiting: false, moving: false },
      { id: "resident-elowen", name: "Elowen", species: "rabbit", x: 11, z: 15, activity: "working", workSiteId: "bridge:10,15", workAction: "bridge", workProgress: 0.4, waiting: false, moving: false, cargo: "timber", cargoLabel: "materials", cargoAmount: 1 },
    ],
    workSites: [
      { id: "bridge:10,15", kind: "bridge", label: "Rope bridge", cell: { x: 11, z: 15 }, active: true, waiting: false, progress: 0.4, workerIds: ["resident-elowen"], blockedReason: null },
      { id: "garden:6,16", kind: "garden", label: "Garden plot", cell: { x: 6, z: 16 }, active: true, waiting: false, progress: 0.3, workerIds: ["resident-fern"], blockedReason: null },
      { id: "store:13,14", kind: "store", label: "Harbor storehouse", cell: { x: 13, z: 14 }, active: false, waiting: false, progress: 0, workerIds: [], blockedReason: null },
    ],
    production: { food: 2 },
    deliveries: 1,
    cargo: { carried: 1, waiting: 0, delivered: 1, spoiled: 0 },
    renderedResidents: [],
    place: {
      v: 1,
      seed: 42,
      preset: "cliffside-harbor",
      heights: { "10,15": 1, "6,16": 0 },
      trees: ["7,2"],
      bridges: [{ id: "bridge:10,15", open: true, cells: [{ x: 10, z: 15 }] }],
      placements: [
        {
          id: "bridge:10,15",
          kind: "bridge",
          cells: [{ x: 10, z: 15 }],
          endpoints: [
            { x: 9, z: 15 },
            { x: 11, z: 15 },
          ],
          variant: "rope",
          status: "open",
        },
      ],
      revision: 1,
      appliedCompletionIds: [],
    },
    core: sampleCore(coreOverrides),
    ...top,
  });
}

function damagedSample(overrides = {}) {
  const base = villageSample();
  return villageSample({
    bridgeOpen: false,
    bridges: [{ id: "bridge:10,15", cells: [{ x: 10, z: 15 }], open: false }],
    graph: { ...base.graph, bridgeOpen: false, connected: false, summary: "201 nodes · 314 edges · 0/1 bridges open" },
    place: { ...base.place, revision: 2, heights: { "10,15": 0, "6,16": 0 }, placements: base.place.placements.map((placement) => ({ ...placement, status: "damaged" })) },
    core: {
      ...sampleCore(),
      environmentRevision: 2,
      graph: {
        ...sampleCore().graph,
        edges: sampleCore().graph.edges.map((edge) =>
          edge.id === "edge:bridge:10,15" ? { ...edge, passable: false } : edge
        ),
      },
      sites: sampleCore().sites.map((site) =>
        site.id === "bridge:10,15" ? { ...site, passable: false } : site
      ),
    },
    ...overrides,
  });
}

function repairedSample(overrides = {}) {
  const base = villageSample();
  const completionId = "completion:evt:455:0";
  return villageSample({
    place: {
      ...base.place,
      revision: 3,
      appliedCompletionIds: [completionId],
    },
    core: {
      ...sampleCore(),
      environmentRevision: 3,
      pendingCompletions: [],
    },
    ...overrides,
  });
}

function demolishedSample(overrides = {}) {
  const base = villageSample();
  return villageSample({
    bridgeOpen: false,
    bridges: [],
    graph: { ...base.graph, bridgeOpen: false, connected: false, summary: "201 nodes · 313 edges · 0/0 bridges open" },
    place: { ...base.place, heights: { "10,15": 0, "6,16": 0 }, placements: [] },
    workSites: villageSample().workSites.filter((site) => site.kind !== "bridge"),
    core: {
      ...sampleCore(),
      graph: {
        ...sampleCore().graph,
        edges: sampleCore().graph.edges.filter((edge) => edge.id !== "edge:bridge:10,15"),
      },
      sites: sampleCore().sites.filter((site) => site.id !== "bridge:10,15"),
    },
    ...overrides,
  });
}

function capture(id, subject = null) {
  const bridge =
    id === "bridge-damaged"
      ? { bridgeOpen: false, repairSitePresent: true }
      : id === "demolition-removed" ||
          id === "demolition-later" ||
          id === "demolition-reloaded"
        ? { bridgeOpen: false, repairSitePresent: false }
        : { bridgeOpen: true, repairSitePresent: true };
  return {
    id,
    label: id,
    simTime: 1,
    framing: { mode: subject ? "focused" : "overview" },
    bridge,
    screenshot: { file: `${id}.png`, bytes: 1024, exists: true, hudHidden: true, hudHiddenVerified: true, pngSignatureOk: true },
    subject: subject ? { id: subject.id, identityKey: `resident:${subject.id}` } : null,
    trackedVisibility: subject
      ? {
          workerId: subject.id,
          subject: { id: `resident:${subject.id}`, visibility: "clear", occlusion: "clear", onScreen: true, subjectVisible: true },
        }
      : { workerId: null, subject: null },
  };
}

function validReport() {
  const fern = { id: "resident-fern", name: "Fern", species: "otter", siteId: "garden:6,16", siteKind: "garden", role: "garden:garden", identityKey: "resident:resident-fern" };
  const elowen = { id: "resident-elowen", name: "Elowen", species: "rabbit", siteId: "bridge:10,15", siteKind: "bridge", role: "bridge:repair", identityKey: "resident:resident-elowen" };
  const dunstan = { id: "resident-dunstan", name: "Dunstan", species: "badger", siteId: "garden:7,16", siteKind: "garden", role: "garden:garden", identityKey: "resident:resident-dunstan" };
  const damageAfter = bridgeDiagnostics(damagedSample(), "bridge:10,15");
  const damageBefore = bridgeDiagnostics(villageSample(), "bridge:10,15");
  const repairAfter = bridgeDiagnostics(repairedSample(), "bridge:10,15");
  const cottagePlacement = {
    id: "cottage:16,6",
    kind: "cottage",
    cells: [{ x: 16, z: 6 }],
    endpoints: [],
    approach: { x: 16, z: 7 },
    facing: Math.PI / 2,
    variant: null,
    status: "open",
  };
  const storedBridgePlacement = {
    id: "bridge:10,15",
    kind: "bridge",
    cells: [{ x: 10, z: 15 }],
    endpoints: [
      { x: 9, z: 15 },
      { x: 11, z: 15 },
    ],
    approach: null,
    facing: null,
    variant: "rope",
    status: "open",
  };
  const cleanStorage = {
    legacyUntouched: true,
    villageSave: {
      v: 2,
      seed: 42,
      tick: 100,
      placeRevision: 3,
      editTypes: ["damageBridge", "placeStructure"],
      edits: [
        { atTick: 50, type: "damageBridge", placementId: "bridge:10,15" },
        { atTick: 100, type: "placeStructure", placement: cottagePlacement },
      ],
      placements: [storedBridgePlacement, cottagePlacement],
    },
  };
  const damageStorage = { legacyUntouched: true, villageSave: { v: 2, seed: 42, tick: 50, editTypes: ["damageBridge"] } };
  const mainCaptures = [
    capture("bridge-open"),
    capture("normal-work", fern),
    capture("bridge-damaged"),
    capture("repair-travel", elowen),
    capture("repair-work", elowen),
    capture("bridge-repaired"),
    capture("resumed-work", dunstan),
    capture("unrelated-edit"),
    capture("reloaded"),
    capture("reloaded-resumed", dunstan),
  ];
  const report = {
    kind: VILLAGE_PROOF_KIND,
    version: VILLAGE_PROOF_VERSION,
    fixture: { seed: 42, preset: "cliffside-harbor" },
    setup: {
      mode: "village",
      seed: 42,
      preset: "cliffside-harbor",
      simSpeed: 0,
      elapsedSeconds: 0,
      baselineMatchesFixture: { ok: true },
      initialStorage: { legacyUntouched: true },
      initialHudHiddenVerified: true,
      layoutFingerprint: "test-layout-42",
    },
    isolation: {
      storageKey: VILLAGE_STORAGE_KEY,
      legacyKeys: ["blocks.village.v1", "blocks.village.v1.sim"],
      legacyUntouchedThroughout: true,
    },
    trackedWorker: fern,
    mapEdits: {
      damage: {
        method: "public-ui-canvas-pointer",
        tool: "crossing",
        action: "right-click",
        modifiers: [],
        changed: true,
        target: { x: 10, z: 15 },
        before: damageBefore,
        after: damageAfter,
        storage: damageStorage,
      },
      unrelatedPlace: {
        method: "public-ui-canvas-pointer",
        tool: "cottage",
        structureKind: "cottage",
        action: "left-click",
        modifiers: [],
        changed: true,
        cell: { x: 16, z: 6 },
        beforePlaceHeight: 0,
        afterPlaceHeight: 0,
        beforePlacement: null,
        afterPlacement: cottagePlacement,
        placeChanged: true,
        bridgeStillOpen: true,
        connectedAfter: true,
        repairSitePreserved: true,
        typedEditPersisted: true,
        authoritativePlacementPersisted: true,
        storagePersisted: true,
        storage: cleanStorage,
      },
    },
    phases: {
      baseline: {
        startSim: 0,
        endSim: 3,
        workObserved: true,
        events: { decisions: 2, travel: 2, work: 1, delivery: 0, eventCount: 5 },
        damageResponse: { canceledTaskCount: 1, siteWaitingCount: 2 },
      },
      damageRepair: {
        durationSeconds: 16,
        repairWorker: elowen,
        after: repairAfter,
        repairTrace: {
          repairedByResident: true,
          causalChain: [{ kind: "task_assigned" }],
          chainKinds: ["task_assigned", "commitment_fulfilled", "travel_arrived", "work_completed", "bridge_repaired"],
          travelsStarted: 2,
          pickupMaterials: 1,
          workStartedEvents: 1,
          workCompletedEvents: 1,
          repairWorkSeconds: 6,
        },
        materials: {
          withdrawnDeltaMaterials: 1,
          consumedDeltaMaterials: 1,
          storeMaterialsBefore: 2,
          storeMaterialsAfter: 1,
        },
        metrics: { decisions: 3, travel: 4, work: 2, delivery: 1 },
      },
      resumed: {
        startSim: 3,
        endSim: 12,
        workObserved: true,
        deliveryObserved: true,
        metrics: { decisions: 4, travel: 3, work: 2, delivery: 2 },
      },
      reload: {
        performed: true,
        crossingPreserved: true,
        repairPreserved: true,
        unrelatedEditPreserved: true,
        unrelatedPlacement: cottagePlacement,
        unrelatedPlacementEqual: true,
        storageRoundTripEqual: true,
        isolatedSaveUsed: true,
        legacyUntouched: true,
        savedEditTypes: ["damageBridge", "placeStructure"],
        savedPlaceStructure: cottagePlacement,
        savedPlaceRevision: 3,
        savedAppliedCompletionIds: ["completion:evt:455:0"],
        stateEqual: {
          simTime: true,
          tick: true,
          graph: true,
          place: true,
          ledger: true,
          stores: true,
          residents: true,
          workSites: true,
          production: true,
          deliveries: true,
        },
        continued: { recoveredWorkAfterReload: true, bridgeStillOpen: true },
      },
    },
    demolition: {
      performed: true,
      distinctFromDamage: true,
      edit: {
        method: "public-ui-canvas-pointer",
        tool: "crossing",
        action: "shift-right-click",
        modifiers: ["Shift"],
        changed: true,
        after: bridgeDiagnostics(demolishedSample(), "bridge:10,15"),
        storage: { legacyUntouched: true, villageSave: { v: 2, editTypes: ["demolishBridge"] } },
      },
      window: {
        durationSeconds: 14,
        bridgeRepairedEvents: 0,
        repairWorkStartedEvents: 0,
        repairSiteSeenDuringWindow: false,
        targetProjectSiteSeenDuringWindow: false,
        targetSiteActivityEvents: 0,
        targetMaterialEventCount: 0,
        nonTargetProjectMaterialEvents: 0,
        nonTargetProjectMaterialSiteIds: [],
        materialsWithdrawnDelta: 0,
        materialsConsumedDelta: 0,
        bridgeOpenAtEnd: false,
        workEvents: 2,
        deliveryEvents: 1,
      },
      reload: {
        crossingRemainsClosed: true,
        repairSiteRemainsAbsent: true,
        targetProjectSiteRemainsAbsent: true,
        legacyUntouched: true,
        savedEditTypes: ["demolishBridge"],
      },
      captures: [
        capture("demolition-removed"),
        capture("demolition-later"),
        capture("demolition-reloaded"),
      ],
    },
    captures: mainCaptures,
    pairedControl: {
      performed: true,
      fixtureSeed: 42,
      seed: 42,
      clock: "1x-live",
      characterization: { sameSeedAndLiveClock: true },
      capture: capture("control-normal-work", fern),
      windows: {
        baseline: {
          treatment: { events: { decisions: 1, travel: 1, work: 1, delivery: 0 } },
          control: { events: { decisions: 1, travel: 1, work: 1, delivery: 0 } },
        },
        repairResponse: {
          treatment: { events: { decisions: 1, travel: 1, work: 1, delivery: 0 } },
          control: { events: { decisions: 2, travel: 1, work: 1, delivery: 1 } },
        },
        resumed: {
          treatment: { events: { decisions: 1, travel: 1, work: 1, delivery: 1 } },
          control: { events: { decisions: 1, travel: 1, work: 1, delivery: 1 } },
        },
        afterEdit: {
          treatment: { events: { decisions: 1, travel: 1, work: 1, delivery: 1 } },
          control: { events: { decisions: 1, travel: 1, work: 1, delivery: 1 } },
        },
      },
    },
    visibilityVsReadability: {
      humanReadability: "unknown",
      caveat: "Automated projection/occlusion is not human understanding.",
    },
    clock: { fastForwardUsed: false, teleportUsed: false },
    pageErrors: [],
    consoleErrors: [],
    gaps: [],
  };
  const siteKinds = collectSiteKinds([
    { workSites: villageSample().workSites },
  ]);
  const adaptationEvents = [
    { id: "a1", time: 1, kind: "task_assigned", actorId: "resident-elowen", siteId: "bridge:10,15" },
    { id: "a2", time: 1.2, kind: "route_changed", actorId: "resident-elowen", nodeId: "cell:11,15" },
    { id: "a3", time: 2, kind: "work_completed", actorId: "resident-elowen", siteId: "bridge:10,15" },
    { id: "a4", time: 3, kind: "cargo_delivered", actorId: "resident-fern", siteId: "store:13,14" },
    { id: "a5", time: 3.2, kind: "resident_idle", actorId: "resident-fern" },
  ];
  const adaptationTreatment = summarizeAdaptationEvents(adaptationEvents);
  const adaptationControl = summarizeAdaptationEvents([
    { id: "c1", time: 1, kind: "task_assigned", actorId: "resident-fern", siteId: "garden:6,16" },
  ]);
  const treatmentSiteActivity = summarizeEventSiteActivity(adaptationEvents, { siteKinds });
  const controlSiteActivity = summarizeEventSiteActivity(
    [{ id: "c1", time: 1, kind: "task_assigned", actorId: "resident-fern", siteId: "garden:6,16" }],
    { siteKinds }
  );
  report.adaptation = {
    treatment: { ...adaptationTreatment, siteActivity: treatmentSiteActivity },
    control: { ...adaptationControl, siteActivity: controlSiteActivity },
    differences: {
      taskAssigned: differenceMetricValue(adaptationTreatment.taskAssigned, adaptationControl.taskAssigned, "events"),
      taskCanceled: differenceMetricValue(adaptationTreatment.taskCanceled, adaptationControl.taskCanceled, "events"),
      routeInvalidated: differenceMetricValue(adaptationTreatment.routeInvalidated, adaptationControl.routeInvalidated, "events"),
      routeChanged: differenceMetricValue(adaptationTreatment.routeChanged, adaptationControl.routeChanged, "events"),
      workCompleted: differenceMetricValue(adaptationTreatment.workCompleted, adaptationControl.workCompleted, "events"),
      cargoDelivered: differenceMetricValue(adaptationTreatment.cargoDelivered, adaptationControl.cargoDelivered, "events"),
      workBySite: compareSiteShareGroups(treatmentSiteActivity.work, controlSiteActivity.work),
      deliveriesBySite: compareSiteShareGroups(treatmentSiteActivity.deliveries, controlSiteActivity.deliveries),
    },
  };
  const makeTimeline = (produced) => [
    { simTime: 0, credits: { storeCargoTotal: 2, storeAvailableTotal: 2, storeCommittedTotal: 0, "produced:food": 0, "delivered:food": 0 }, storeStock: [] },
    { simTime: 2, credits: { storeCargoTotal: 2 + produced, storeAvailableTotal: 2 + produced, storeCommittedTotal: 0, "produced:food": produced, "delivered:food": 0 }, storeStock: [] },
    { simTime: 5, credits: { storeCargoTotal: 2 + produced, storeAvailableTotal: 2 + produced, storeCommittedTotal: 0, "produced:food": produced, "delivered:food": produced }, storeStock: [] },
    { simTime: 8, credits: { storeCargoTotal: 3 + produced, storeAvailableTotal: 3 + produced, storeCommittedTotal: 0, "produced:food": produced + 1, "delivered:food": produced + 1 }, storeStock: [] },
  ];
  report.macro = {
    matchedWindowSeconds: 2,
    windows: buildMatchedMacroWindows({
      treatmentEvents: adaptationEvents,
      controlEvents: [{ id: "c2", time: 1, kind: "work_completed", actorId: "resident-fern", siteId: "garden:6,16" }],
      treatmentTimeline: makeTimeline(1),
      controlTimeline: makeTimeline(0),
      early: { startSim: 0, endSim: 2 },
      late: { startSim: 5, endSim: 8 },
      siteKinds,
      toleranceSeconds: 1,
    }),
  };
  report.reproducibility = {
    seed: 42,
    preset: "cliffside-harbor",
    layout: {
      fixturePath: "fixtures/village/cliffside-harbor-seed-42.json",
      fingerprint: "test-layout-42",
      placementId: "bridge:10,15",
      bridgeCell: { x: 10, z: 15 },
      heightsCount: 2,
      treeCount: 1,
    },
    clock: { playback: "1x-live", fixedStepSeconds: 0.02, durationSim: 20 },
    commands: [
      {
        branch: "treatment",
        atSim: 3,
        kind: "map-edit",
        method: "public-ui-canvas-pointer",
        tool: "crossing",
        action: "right-click",
        cell: { x: 10, z: 15 },
        expectedEffect: "damage crossing while retaining repair site",
      },
      {
        branch: "treatment",
        atSim: 12,
        kind: "map-edit",
        method: "public-ui-canvas-pointer",
        tool: "cottage",
        structureKind: "cottage",
        action: "left-click",
        cell: { x: 16, z: 6 },
        expectedEffect:
          "place a typed Cottage through the public Cottage tool while preserving the repaired crossing",
      },
    ],
    control: { branch: "control", commands: [] },
  };
  report.pairedControl.layoutFingerprint = "test-layout-42";
  report.subjectFraming = summarizeSubjectFraming(report);
  report.unlabeledClipProtocol = UNLABELED_CLIP_PROTOCOL;
  report.viewerComprehension = createUnmeasuredViewerComprehension();
  return report;
}

test("projectWorldToScreen matches the live camera projection with view offset", () => {
  const actor = projectWorldToScreen(CAMERA, {
    x: 1.5,
    y: 0.40187476390416066,
    z: 3.507194511670524,
  });
  assert.ok(actor);
  assert.ok(Math.abs(actor.x - 604.5556) < 0.05);
  assert.ok(Math.abs(actor.y - 483.3785) < 0.05);
  const bridge = projectWorldToScreen(CAMERA, gridCellWorld({ x: 10, z: 15 }));
  assert.ok(bridge);
  assert.ok(Math.abs(bridge.x - 471.1767) < 0.05);
  assert.ok(Math.abs(bridge.y - 433.8334) < 0.05);
  assert.equal(
    projectWorldToScreen(CAMERA, {
      x: CAMERA.position.x + 20,
      y: CAMERA.position.y,
      z: CAMERA.position.z + 20,
    }),
    null
  );
});

test("resolveBridgeCell and resolveBridgeSiteId use explicit resolved bridge placements", () => {
  const cell = resolveBridgeCell(
    {
      graph: {
        bridges: [{ id: "bridge:10,15", cells: [{ x: 10, z: 15 }], open: true }],
      },
    },
    { x: 10, z: 15 }
  );
  assert.deepEqual(cell, {
    x: 10,
    z: 15,
    bridgeId: "bridge:10,15",
    source: "layout-target-bridge",
  });
  const fallback = resolveBridgeCell({
    bridgeCell: { x: 10, z: 15 },
    bridges: [{ id: "bridge:10,15", cells: [{ x: 10, z: 15 }], open: true }],
  });
  assert.deepEqual(fallback, {
    x: 10,
    z: 15,
    bridgeId: "bridge:10,15",
    source: "graph-bridge-placement",
  });
  assert.equal(
    resolveBridgeSiteId(
      { place: { placements: [{ id: "bridge:10,15" }] } },
      { x: 10, z: 15, bridgeId: "bridge:10,15" }
    ),
    "bridge:10,15"
  );
  assert.equal(
    resolveBridgeSiteId({ place: { placements: [{ id: "bridge:10,15" }] } }),
    "bridge:10,15"
  );
});

test("selectTrackedWorker prefers ordinary garden/fishing work and never picks the repairer", () => {
  const sample = villageSample();
  const tracked = selectTrackedWorker(sample);
  assert.equal(tracked.id, "resident-fern");
  assert.equal(tracked.siteKind, "garden");
  assert.equal(tracked.identityKey, "resident:resident-fern");

  const repairOnly = villageSample({
    residents: [
      { id: "resident-gale", name: "Gale", x: 5, z: 17, activity: "idle", waiting: true },
    ],
    workSites: [
      { id: "bridge:10,15", kind: "bridge", active: true, waiting: false, workerIds: ["resident-elowen"] },
    ],
    core: {
      ...sampleCore(),
      sites: [sampleCore().sites[1]],
      residents: [
        {
          id: "resident-elowen",
          name: "Elowen",
          nodeId: "cell:11,15",
          carried: {},
          task: { kind: "work", siteId: "bridge:10,15", phase: "working", workNodeId: "cell:11,15" },
          travel: null,
        },
        {
          id: "resident-gale",
          name: "Gale",
          nodeId: "cell:5,17",
          carried: {},
          task: { kind: "idle", reason: "no_reachable_store" },
          travel: null,
        },
      ],
    },
  });
  assert.equal(selectTrackedWorker(repairOnly), null);
});

test("selectRepairWorker and selectResumedWorker link identities by actual task", () => {
  const repair = selectRepairWorker(villageSample(), "bridge:10,15");
  assert.equal(repair.id, "resident-elowen");
  assert.equal(repair.siteKind, "bridge");
  assert.equal(repair.identityKey, "resident:resident-elowen");
  const resumed = selectResumedWorker(villageSample(), "bridge:10,15");
  assert.equal(resumed.id, "resident-fern");
  assert.equal(resumed.siteKind, "garden");
});

test("bridgeDiagnostics distinguishes retained repair site from permanent demolition", () => {
  const open = bridgeDiagnostics(villageSample(), "bridge:10,15");
  assert.equal(open.bridgeOpen, true);
  assert.equal(open.repairSitePresent, true);
  assert.equal(open.coreBridgeEdgePresent, true);
  assert.equal(open.coreBridgeEdgePassable, true);
  assert.equal(open.placeHeightAtBridge, 1);

  const damaged = bridgeDiagnostics(damagedSample(), "bridge:10,15");
  assert.equal(damaged.bridgeOpen, false);
  assert.equal(damaged.connected, false);
  assert.equal(damaged.placementId, "bridge:10,15");
  assert.equal(damaged.placementStatus, "damaged");
  assert.equal(damaged.environmentRevision, 2);
  assert.equal(damaged.repairSitePresent, true);
  assert.equal(damaged.coreBridgeEdgePresent, true);
  assert.equal(damaged.coreBridgeEdgePassable, false);
  assert.equal(damaged.placeHeightAtBridge, 0);

  const repaired = bridgeDiagnostics(repairedSample(), "bridge:10,15");
  assert.equal(repaired.placementId, "bridge:10,15");
  assert.equal(repaired.placementStatus, "open");
  assert.equal(repaired.environmentRevision, 3);
  assert.deepEqual(repaired.appliedCompletionIds, ["completion:evt:455:0"]);
  assert.deepEqual(repaired.pendingCompletionIds, []);

  const demolished = bridgeDiagnostics(demolishedSample(), "bridge:10,15");
  assert.equal(demolished.bridgeOpen, false);
  assert.equal(demolished.connected, false);
  assert.equal(demolished.placementId, "bridge:10,15");
  assert.equal(demolished.placementStatus, null);
  assert.equal(demolished.repairSitePresent, false);
  assert.equal(demolished.coreBridgeEdgePresent, false);
  assert.equal(demolished.coreBridgeEdgePassable, false);
  assert.equal(demolished.placeHeightAtBridge, 0);

  // A remaining sibling bridge must not hijack diagnostics for the removed
  // target placement/cell.
  const removedWithSibling = demolishedSample({
    bridgeCell: { x: 10, z: 6 },
    place: {
      ...demolishedSample().place,
      heights: { "10,15": 0, "6,16": 0, "10,6": 1 },
    },
  });
  const removedDiag = bridgeDiagnostics(removedWithSibling, "bridge:10,15");
  assert.deepEqual(removedDiag.bridgeCell, { x: 10, z: 15 });
  assert.equal(removedDiag.placeHeightAtBridge, 0);
  assert.equal(removedDiag.repairSitePresent, false);
  assert.equal(removedDiag.coreBridgeEdgePresent, false);
});

test("credit classification separates production, deliveries, and repair material consumption", () => {
  const beforeSample = villageSample({
    core: {
      ...sampleCore(),
      ledger: {
        ...sampleCore().ledger,
        produced: {},
        delivered: {},
        withdrawn: {},
        consumed: {},
      },
    },
  });
  const before = buildCreditSnapshot(beforeSample, null);
  const afterSample = villageSample({
    production: { food: 3 },
    deliveries: 2,
    cargo: { carried: 0, waiting: 0, delivered: 2, spoiled: 0 },
    core: {
      ...sampleCore(),
      ledger: {
        ...sampleCore().ledger,
        produced: { food: 3 },
        delivered: { food: 2 },
        withdrawn: { materials: 1 },
        consumed: { materials: 1 },
      },
    },
  });
  const deltas = diffCredit(before, buildCreditSnapshot(afterSample, null));
  const cls = classifyCreditDeltas(deltas);
  assert.ok(cls.deliveredDelta > 0);
  assert.ok(cls.producedDelta > 0);
  assert.equal(cls.materialsWithdrawnDelta, 1);
  assert.equal(cls.materialsConsumedDelta, 1);
});

test("event window summary measures decisions, travel, work and delivery separately", () => {
  const events = [
    { id: "e1", time: 0.02, kind: "task_assigned", actorId: "resident-elowen", siteId: "bridge:10,15", cargo: { materials: 1 } },
    { id: "e2", time: 0.02, kind: "commitment_reserved", actorId: "resident-elowen", siteId: "store:13,14", cargo: { materials: 1 } },
    { id: "e3", time: 0.02, kind: "travel_started", actorId: "resident-elowen", cargo: {} },
    { id: "e4", time: 4.52, kind: "travel_arrived", actorId: "resident-elowen", cargo: {} },
    { id: "e5", time: 4.52, kind: "commitment_fulfilled", actorId: "resident-elowen", siteId: "store:13,14", cargo: { materials: 1 } },
    { id: "e6", time: 6.02, kind: "work_started", actorId: "resident-elowen", siteId: "bridge:10,15", cargo: {} },
    { id: "e7", time: 12.02, kind: "work_completed", actorId: "resident-elowen", siteId: "bridge:10,15", cargo: { materials: 1 } },
    { id: "e8", time: 12.02, kind: "bridge_repaired", actorId: "resident-elowen", siteId: "bridge:10,15", cargo: {} },
    { id: "e9", time: 13.0, kind: "cargo_delivered", actorId: "resident-fern", siteId: "store:13,14", cargo: { food: 1 } },
    { id: "e10", time: 20.0, kind: "task_assigned", actorId: "resident-fern", siteId: "garden:6,16", cargo: { food: 1 } },
  ];
  const all = summarizeEventWindow(events, 0, 14, { includeStart: true, includeEnd: true });
  assert.equal(all.decisions, 2);
  assert.equal(all.travel, 2);
  assert.equal(all.work, 3);
  assert.equal(all.delivery, 2);
  assert.equal(all.bridgesRepaired, 1);
  assert.equal(all.repairWorkCompleted, 1);
  assert.equal(all.produceWorkCompleted, 0);
  assert.equal(categorizeEventKind("work_completed"), "work");
  const elowen = summarizeEventWindow(events, 0, 14, { actorId: "resident-elowen" });
  assert.equal(elowen.decisions, 2);
  assert.equal(elowen.travel, 2);
  assert.equal(elowen.work, 3);
  assert.equal(elowen.delivery, 1);
  assert.equal(elowen.cargoDelivered, 0);
  const windowed = summarizeEventWindow(events, 6, 13.2, { includeStart: true, includeEnd: true });
  assert.equal(windowed.work, 3);
  assert.equal(windowed.delivery, 1);
  assert.equal(windowed.decisions, 0);
});

test("summarizeRepairTrace builds an actor-attributed causal chain with timed work", () => {
  const repairWorker = {
    id: "resident-elowen",
    name: "Elowen",
    species: "rabbit",
    siteId: "bridge:10,15",
    siteKind: "bridge",
    workSiteId: "bridge:10,15",
    identityKey: "resident:resident-elowen",
  };
  const events = [
    { id: "g0", time: 3, kind: "graph_replaced", actorId: "player", causeId: null, cargo: {}, summary: "graph" },
    { id: "e1", time: 11.52, kind: "task_assigned", actorId: "resident-elowen", siteId: "bridge:10,15", causeId: "g0", cargo: { materials: 1 }, summary: "assigned bridge" },
    { id: "e2", time: 11.52, kind: "commitment_reserved", actorId: "resident-elowen", siteId: "store:13,14", causeId: "e1", cargo: { materials: 1 }, summary: "reserves" },
    { id: "e3", time: 11.52, kind: "commitment_fulfilled", actorId: "resident-elowen", siteId: "store:13,14", causeId: "e1", cargo: { materials: 1 }, summary: "picks up" },
    { id: "e4", time: 11.52, kind: "travel_started", actorId: "resident-elowen", causeId: "e3", cargo: {}, summary: "departs" },
    { id: "e5", time: 13.02, kind: "travel_arrived", actorId: "resident-elowen", causeId: "e4", cargo: {}, summary: "arrives" },
    { id: "e6", time: 13.02, kind: "work_started", actorId: "resident-elowen", siteId: "bridge:10,15", causeId: "e5", cargo: {}, summary: "work" },
    { id: "e7", time: 19.02, kind: "work_completed", actorId: "resident-elowen", siteId: "bridge:10,15", edgeId: "edge:bridge:10,15", causeId: "e6", cargo: { materials: 1 }, summary: "repair work" },
    { id: "e8", time: 19.02, kind: "bridge_repaired", actorId: "resident-elowen", siteId: "bridge:10,15", edgeId: "edge:bridge:10,15", causeId: "e7", cargo: {}, summary: "repaired" },
    { id: "e9", time: 19.02, kind: "task_completed", actorId: "resident-elowen", siteId: "bridge:10,15", causeId: "e8", cargo: {}, summary: "completed work task" },
    { id: "e10", time: 19.02, kind: "task_assigned", actorId: "resident-elowen", siteId: "garden:8,16", causeId: "e9", cargo: { food: 1 }, summary: "assigned garden" },
  ];
  const trace = summarizeRepairTrace(events, repairWorker, "bridge:10,15");
  assert.equal(trace.repairedByResident, true);
  assert.equal(trace.assignmentAtSim, 11.52);
  assert.equal(trace.pickupAtSim, 11.52);
  assert.equal(trace.workStartedAtSim, 13.02);
  assert.equal(trace.repairedAtSim, 19.02);
  assert.equal(trace.repairWorkSeconds, 6);
  assert.equal(trace.pickupMaterials, 1);
  assert.equal(trace.consumedMaterials, 1);
  assert.ok(trace.chainKinds.includes("commitment_fulfilled"));
  assert.ok(trace.chainKinds.includes("travel_arrived"));
  assert.ok(trace.chainKinds.includes("work_completed"));
  assert.ok(trace.chainKinds.includes("bridge_repaired"));
  assert.equal(trace.causalChain.at(-1).kind, "bridge_repaired");
  const trackedSummary = summarizeVillageTrace(events, repairWorker);
  assert.equal(trackedSummary.cargoProducedEvents, 0);
  assert.equal(trackedSummary.workCompletions, 1);
  assert.equal(trace.travelsStarted, 1);
  assert.equal(trace.workStartedEvents, 1);
  assert.equal(trace.workCompletedEvents, 1);
  const withPriorTask = [
    {
      id: "p1",
      time: 10,
      kind: "task_completed",
      actorId: "resident-elowen",
      siteId: "fishing:17,14",
      causeId: null,
      cargo: {},
      summary: "prior task",
    },
    ...events.map((event) =>
      event.id === "e1" ? { ...event, causeId: "p1" } : event
    ),
  ];
  const segmented = summarizeRepairTrace(withPriorTask, repairWorker, "bridge:10,15");
  assert.equal(segmented.causalChain[0].kind, "task_assigned");
  assert.equal(segmented.causalChain[0].siteId, "bridge:10,15");
  assert.equal(segmented.causalChain.some((entry) => entry.id === "p1"), false);
  assert.equal(segmented.segmentEvents.some((event) => event.id === "p1"), false);
  assert.equal(segmented.assignments, 1);
});

test("visibility selection keeps subject identity separate from readability", () => {
  const tracked = { id: "resident-fern", identityKey: "resident:resident-fern" };
  const match = selectTrackedVisibility(
    [
      { id: "resident:resident-fern", visibility: "occluded", identity: { key: "resident:resident-fern", simAgentId: "resident-fern" } },
      { id: "resident:resident-elowen", visibility: "clear", identity: { key: "resident:resident-elowen", simAgentId: "resident-elowen" } },
    ],
    tracked
  );
  assert.equal(match.subject.id, "resident:resident-fern");
  assert.equal(match.subject.visibility, "occluded");
});

test("validation accepts a complete fresh integrated proof report", () => {
  const result = validateVillageProofReport(validReport());
  assert.deepEqual(result.failures, []);
  assert.equal(result.ok, true);
});

test("validation rejects non-public damage, short repair work, wrong consumption and missing repair site", () => {
  const report = validReport();
  report.mapEdits.damage.method = "internal-command";
  report.mapEdits.damage.action = "left-click";
  report.mapEdits.damage.after = demolishedSample() && bridgeDiagnostics(damagedSample(), "bridge:10,15");
  report.mapEdits.damage.after.repairSitePresent = false;
  report.phases.damageRepair.repairTrace.repairWorkSeconds = 0.5;
  report.phases.damageRepair.repairTrace.repairedByResident = false;
  report.phases.damageRepair.materials.consumedDeltaMaterials = 0;
  const result = validateVillageProofReport(report);
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((failure) => failure.includes("public canvas pointer")));
  assert.ok(result.failures.some((failure) => failure.includes("plain right-click")));
  assert.ok(result.failures.some((failure) => failure.includes("retain a repairable crossing site")));
  assert.ok(result.failures.some((failure) => failure.includes("shorter than the 6s work rule")));
  assert.ok(result.failures.some((failure) => failure.includes("actual resident actor")));
  assert.ok(result.failures.some((failure) => failure.includes("consume exactly 1 materials")));
});

test("validation rejects broken unrelated edit, reload mismatch and demo distinction failures", () => {
  const report = validReport();
  report.mapEdits.unrelatedPlace.bridgeStillOpen = false;
  report.mapEdits.unrelatedPlace.storage.villageSave.editTypes = ["erase", "demolish"];
  report.phases.reload.stateEqual.ledger = false;
  report.phases.reload.savedEditTypes = ["erase"];
  report.phases.reload.isolatedSaveUsed = false;
  report.phases.reload.saveEditLogWipedOnReload = true;
  report.demolition.edit.after.repairSitePresent = true;
  report.demolition.edit.modifiers = [];
  report.demolition.edit.action = "right-click";
  report.demolition.window.bridgeRepairedEvents = 1;
  report.demolition.window.materialsWithdrawnDelta = 1;
  report.demolition.reload.savedEditTypes = ["erase"];
  // Non-target autonomous construction projects may use materials.
  report.demolition.window.materialsWithdrawnDelta = 2;
  report.demolition.window.materialsConsumedDelta = 1;
  report.demolition.window.nonTargetProjectMaterialEvents = 2;
  report.demolition.window.nonTargetProjectMaterialSiteIds = [
    "project:bridge:10,7",
  ];
  report.demolition.window.targetMaterialEventCount = 1;
  const result = validateVillageProofReport(report);
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((failure) => failure.includes("unrelated edit disturbed crossing")));
  assert.ok(result.failures.some((failure) => failure.includes("unrelated placement was not persisted")));
  assert.ok(result.failures.some((failure) => failure.includes("reload state mismatch: ledger")));
  assert.ok(result.failures.some((failure) => failure.includes("not [damageBridge,placeStructure]")));
  assert.ok(result.failures.some((failure) => failure.includes("did not restore from the isolated village save")));
  assert.ok(result.failures.some((failure) => failure.includes("wiped the recorded edit log")));
  assert.ok(result.failures.some((failure) => failure.includes("did not remove the repair site")));
  assert.ok(result.failures.some((failure) => failure.includes("not Shift+right-click")));
  assert.ok(result.failures.some((failure) => failure.includes("unexpectedly reported a repair event")));
  assert.ok(result.failures.some((failure) => failure.includes("consumed/withdrew repair materials")));
  assert.ok(result.failures.some((failure) => failure.includes("demolition save did not contain")));
});

test("validation allows non-target construction project materials while rejecting target crossing use", () => {
  const report = validReport();
  report.demolition.window.materialsWithdrawnDelta = 2;
  report.demolition.window.materialsConsumedDelta = 1;
  report.demolition.window.nonTargetProjectMaterialEvents = 2;
  report.demolition.window.nonTargetProjectMaterialSiteIds = [
    "project:bridge:10,7",
  ];
  report.demolition.window.targetMaterialEventCount = 0;
  report.subjectFraming = summarizeSubjectFraming(report);
  const attributed = validateVillageProofReport(report);
  assert.deepEqual(attributed.failures, []);

  const unattributed = validReport();
  unattributed.demolition.window.materialsWithdrawnDelta = 2;
  unattributed.demolition.window.materialsConsumedDelta = 1;
  unattributed.demolition.window.nonTargetProjectMaterialEvents = 0;
  unattributed.subjectFraming = summarizeSubjectFraming(unattributed);
  assert.ok(
    validateVillageProofReport(unattributed).failures.some((failure) =>
      failure.includes("unattributed materials")
    )
  );

  const targetActivity = validReport();
  targetActivity.demolition.window.targetSiteActivityEvents = 1;
  targetActivity.demolition.window.targetProjectSiteSeenDuringWindow = true;
  targetActivity.subjectFraming = summarizeSubjectFraming(targetActivity);
  const rejected = validateVillageProofReport(targetActivity);
  assert.ok(
    rejected.failures.some((failure) =>
      failure.includes("activity on the removed crossing")
    )
  );
  assert.ok(
    rejected.failures.some((failure) =>
      failure.includes("project site for the demolished crossing")
    )
  );
});

test("validation rejects human readable claims, missing captures and non-visible subjects", () => {
  const report = validReport();
  report.visibilityVsReadability.humanReadability = "clear";
  report.visibilityVsReadability.caveat = "";
  report.captures.find((entry) => entry.id === "repair-work").trackedVisibility.subject.visibility = "occluded";
  report.captures = report.captures.filter((entry) => entry.id !== "reloaded-resumed");
  report.demolition.captures = [];
  report.clock.fastForwardUsed = true;
  const result = validateVillageProofReport(report);
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((failure) => failure.includes("human readability explicitly unknown")));
  assert.ok(result.failures.some((failure) => failure.includes("distinguish automated visibility")));
  assert.ok(result.failures.some((failure) => failure.includes("repair-work: subject visibility is occluded")));
  assert.ok(result.failures.some((failure) => failure.includes("missing capture reloaded-resumed")));
  assert.ok(result.failures.some((failure) => failure.includes("missing capture demolition-removed")));
  assert.ok(result.failures.some((failure) => failure.includes("clock intervention")));
});

test("event window summaries exclude idle trace churn when requested", () => {
  const events = [
    { id: "i1", time: 0.5, kind: "task_assigned", actorId: "resident-fern", siteId: "garden:6,16" },
    { id: "i2", time: 1, kind: "resident_idle", actorId: "resident-fern", summary: "idle" },
    { id: "i3", time: 1.5, kind: "resident_hungry", actorId: "resident-fern", summary: "hungry" },
    { id: "i4", time: 2, kind: "work_completed", actorId: "resident-fern", siteId: "garden:6,16" },
  ];
  const excluded = summarizeEventWindow(events, 0, 3, { excludeIdleTrace: true });
  assert.equal(excluded.eventCount, 2);
  assert.equal(excluded.decisions, 1);
  assert.equal(excluded.work, 1);
  assert.equal(excluded.excludedIdleEvents, 2);
  const legacy = summarizeEventWindow(events, 0, 3);
  assert.equal(legacy.eventCount, 4);
  assert.equal(legacy.excludedIdleEvents, 0);
});

test("site activity separates work and deliveries with explicit zero/missing semantics", () => {
  const siteKinds = { garden: "garden", store: "store" };
  const events = [
    { id: "s1", time: 1, kind: "work_completed", actorId: "resident-fern", siteId: "garden" },
    { id: "s2", time: 2, kind: "work_completed", actorId: "resident-fern", siteId: "garden" },
    { id: "s3", time: 3, kind: "cargo_delivered", actorId: "resident-fern", siteId: "store" },
    { id: "s4", time: 3.5, kind: "resident_idle", actorId: "resident-fern" },
  ];
  const summary = summarizeEventSiteActivity(events, { siteKinds, startSim: 0, endSim: 4 });
  assert.equal(summary.excludedIdleEvents.value, 1);
  assert.equal(summary.work.total.value, 2);
  assert.equal(summary.work.sites.length, 1);
  assert.equal(summary.work.sites[0].siteId, "garden");
  assert.equal(summary.work.sites[0].siteKind, "garden");
  assert.equal(summary.work.sites[0].share.value, 1);
  assert.equal(summary.work.sites[0].share.numerator, 2);
  assert.equal(summary.work.sites[0].share.denominator, 2);
  assert.equal(summary.work.topSiteShare.value, 1);
  assert.equal(summary.deliveries.total.value, 1);
  assert.equal(summary.deliveries.sites[0].siteKind, "store");

  const empty = summarizeEventSiteActivity([], { siteKinds });
  assert.equal(empty.work.total.value, 0);
  assert.deepEqual(empty.work.sites, []);
  assert.equal(empty.work.topSiteShare.value, null);
  assert.equal(empty.work.topSiteShare.unavailableReason, "no_work_completed_events");
  assert.equal(empty.deliveries.total.value, 0);
  assert.equal(empty.deliveries.topSiteShare.value, null);

  const windowed = summarizeEventSiteActivity(events, {
    siteKinds,
    startSim: 2,
    endSim: 3,
    includeStart: false,
    includeEnd: true,
  });
  assert.equal(windowed.work.total.value, 0);
  assert.equal(windowed.deliveries.total.value, 1);
  assert.equal(windowed.excludedIdleEvents.value, 0);
});

test("adaptation reports actual route events and never invents a detour", () => {
  const events = [
    { id: "r1", time: 1, kind: "route_changed", actorId: "resident-elowen", nodeId: "cell:11,15", summary: "reroutes" },
    { id: "r2", time: 1.5, kind: "route_changed", actorId: "resident-elowen", nodeId: "cell:10,15", summary: "reroutes again" },
    { id: "r3", time: 2, kind: "route_invalidated", actorId: "resident-fern", nodeId: "cell:9,15", summary: "severed" },
    { id: "r4", time: 3, kind: "resident_idle", actorId: "resident-fern", summary: "idle" },
  ];
  const summary = summarizeAdaptationEvents(events);
  assert.equal(summary.routeChanged.value, 2);
  assert.equal(summary.routeInvalidated.value, 1);
  assert.equal(summary.routeChangeObserved.value, 3);
  assert.equal(summary.routeChangedActors.value, 2);
  assert.deepEqual(summary.routeChangedActorIds, ["resident-elowen", "resident-fern"]);
  assert.deepEqual(
    summary.routeEvents.map((entry) => [entry.kind, entry.actorId]),
    [
      ["route_changed", "resident-elowen"],
      ["route_changed", "resident-elowen"],
      ["route_invalidated", "resident-fern"],
    ]
  );
  assert.equal(summary.excludedIdleEvents.value, 1);

  const quiet = summarizeAdaptationEvents([
    { id: "q1", time: 1, kind: "resident_idle", actorId: "resident-fern" },
  ]);
  assert.equal(quiet.routeChangeObserved.value, 0);
  assert.deepEqual(quiet.routeEvents, []);
  assert.equal(quiet.routeChangedActors.value, 0);
  const windowed = summarizeAdaptationEvents(events, { startSim: 1.4, endSim: 2.5 });
  assert.equal(windowed.routeChanged.value, 1);
  assert.equal(windowed.routeInvalidated.value, 1);
  assert.equal(windowed.excludedIdleEvents.value, 0);
});

test("validation rejects legacy untyped place edits, wrong tools and unpersisted typed reload state", () => {
  const report = validReport();
  report.mapEdits.unrelatedPlace.tool = "crossing";
  report.mapEdits.unrelatedPlace.structureKind = null;
  report.mapEdits.unrelatedPlace.beforePlaceHeight = 0;
  report.mapEdits.unrelatedPlace.afterPlaceHeight = 1;
  report.mapEdits.unrelatedPlace.afterPlacement = null;
  report.mapEdits.unrelatedPlace.storage.villageSave.editTypes = [
    "damageBridge",
    "place",
  ];
  report.mapEdits.unrelatedPlace.storage.villageSave.edits = [
    { atTick: 50, type: "damageBridge", placementId: "bridge:10,15" },
    { atTick: 100, type: "place", x: 16, z: 6 },
  ];
  report.mapEdits.unrelatedPlace.storage.villageSave.placements =
    report.mapEdits.unrelatedPlace.storage.villageSave.placements.filter(
      (placement) => placement.kind !== "cottage"
    );
  report.phases.reload.savedEditTypes = ["damageBridge", "place"];
  report.phases.reload.savedPlaceStructure = null;
  report.phases.reload.unrelatedPlacement = null;
  report.phases.reload.unrelatedPlacementEqual = false;
  report.phases.reload.storageRoundTripEqual = false;
  for (const command of report.reproducibility.commands) {
    if (command.tool === "cottage") command.tool = "crossing";
  }
  const result = validateVillageProofReport(report);
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((failure) => failure.includes("did not use the public Cottage tool")));
  assert.ok(result.failures.some((failure) => failure.includes("explicit typed Cottage placement kind")));
  assert.ok(result.failures.some((failure) => failure.includes("unexpectedly changed cell height")));
  assert.ok(result.failures.some((failure) => failure.includes("did not create a typed Cottage placement")));
  assert.ok(result.failures.some((failure) => failure.includes("isolated placeStructure record")));
  assert.ok(result.failures.some((failure) => failure.includes("authoritative placeStructure edit record")));
  assert.ok(result.failures.some((failure) => failure.includes("authoritative v2 place snapshot did not contain")));
  assert.ok(result.failures.some((failure) => failure.includes("not [damageBridge,placeStructure]")));
  assert.ok(result.failures.some((failure) => failure.includes("did not preserve the typed Cottage placement")));
  assert.ok(result.failures.some((failure) => failure.includes("changed the unrelated typed placement snapshot")));
  assert.ok(result.failures.some((failure) => failure.includes("identical persisted save snapshot")));
  assert.ok(result.failures.some((failure) => failure.includes("lacked the persisted typed Cottage placeStructure record")));
  assert.ok(result.failures.some((failure) => failure.includes("reproducibility did not record the public Cottage placeStructure edit")));
});

test("dynamic layout helpers derive cells and fingerprints from inspection", () => {
  const sample = villageSample();
  assert.deepEqual(selectStoreCell(sample), { x: 13, z: 14 });
  assert.equal(placementAtCell(sample, { x: 10, z: 15 })?.id, "bridge:10,15");
  assert.equal(placementAtCell(sample, { x: 16, z: 6 }), null);
  assert.deepEqual(
    selectUnrelatedPlaceCell(sample, { x: 10, z: 15 }, { x: 16, z: 6 }),
    { x: 16, z: 6 }
  );
  const scanned = selectUnrelatedPlaceCell(sample, { x: 10, z: 15 }, { x: 10, z: 15 });
  assert.ok(scanned);
  assert.notDeepEqual(scanned, { x: 10, z: 15 });
  assert.notDeepEqual(scanned, { x: 11, z: 15 });
  assert.notDeepEqual(scanned, { x: 13, z: 14 });
  assert.notDeepEqual(scanned, { x: 6, z: 16 });
  // Preferred cells outside the walkable graph nodes are never selected.
  assert.deepEqual(
    selectUnrelatedPlaceCell(sample, { x: 10, z: 15 }, { x: 0, z: 0 }),
    { x: 16, z: 6 }
  );
  // Tree occupancy and resident occupancy reject candidates before falling back.
  const treeBlocked = structuredClone(sample);
  treeBlocked.place.treeCells.push("16,6");
  treeBlocked.place.trees = treeBlocked.place.treeCells.length;
  assert.deepEqual(
    selectUnrelatedPlaceCell(treeBlocked, { x: 10, z: 15 }, { x: 16, z: 6 }),
    { x: 20, z: 20 }
  );
  treeBlocked.renderedResidents.push({
    id: "resident-blocking",
    gridX: 20,
    gridZ: 20,
    x: 20,
    z: 20,
  });
  assert.equal(
    selectUnrelatedPlaceCell(treeBlocked, { x: 10, z: 15 }, { x: 16, z: 6 }),
    null
  );
  assert.equal(
    selectUnrelatedPlaceCells(sample, { x: 10, z: 15 }, { x: 10, z: 15 }).length,
    2
  );
  const fingerprint = layoutFingerprintFromSample(sample);
  assert.match(fingerprint, /^[0-9a-f]{8}-\d+n-\d+e-\d+s$/);
  assert.equal(layoutFingerprintFromSample(villageSample()), fingerprint);
  const edited = villageSample({
    place: {
      ...sample.place,
      heights: { ...sample.place.heights, "18,18": 1 },
    },
  });
  assert.notEqual(layoutFingerprintFromSample(edited), fingerprint);
  assert.deepEqual(
    collectSiteKinds([{ workSites: sample.workSites }]),
    {
      "bridge:10,15": "bridge",
      "garden:6,16": "garden",
      "store:13,14": "store",
    }
  );
});

test("subject framing separates visibility, continuity, action and consequence evidence", () => {
  const report = validReport();
  const framing = summarizeSubjectFraming(report);
  assert.equal(framing.humanReadability, "unknown");
  assert.equal(framing.visibilityCounts.clear, 6);
  assert.equal(framing.visibilityCounts.missing, 0);
  assert.equal(framing.actionFraming.clearFocusedCount.value, 6);
  assert.equal(framing.actionFraming.clearFocusedShare.value, 1);
  assert.equal(framing.consequenceFraming.framedCount.value, 8);
  assert.equal(framing.consequenceFraming.framedShare.value, 1);
  const repairGroup = framing.continuity.groups.find((group) =>
    group.captureIds.includes("repair-travel")
  );
  assert.equal(repairGroup.sameSubject, true);
  assert.equal(framing.continuity.subjectRows.length, 6);

  const occluded = structuredClone(report);
  const repairWork = occluded.captures.find((entry) => entry.id === "repair-work");
  repairWork.trackedVisibility.subject.visibility = "occluded";
  const degraded = summarizeSubjectFraming(occluded);
  assert.equal(degraded.visibilityCounts.occluded, 1);
  assert.equal(
    degraded.actionFraming.captures.find((entry) => entry.id === "repair-work").status,
    "subject_occluded"
  );
  assert.equal(degraded.actionFraming.clearFocusedCount.value, 5);
  assert.equal(degraded.clearSubjectShare.value, 0.8333);

  const unframed = structuredClone(report);
  unframed.captures.find((entry) => entry.id === "bridge-damaged").bridge.bridgeOpen = true;
  const badConsequence = summarizeSubjectFraming(unframed);
  assert.equal(
    badConsequence.consequenceFraming.captures.find((entry) => entry.id === "bridge-damaged").framed,
    false
  );
  assert.equal(badConsequence.consequenceFraming.framedCount.value, 7);
});

test("matched macro windows use identical boundaries and explicit missing stock semantics", () => {
  const events = [
    { id: "m1", time: 1, kind: "work_completed", actorId: "resident-fern", siteId: "garden:6,16" },
    { id: "m2", time: 2, kind: "cargo_delivered", actorId: "resident-fern", siteId: "store:13,14" },
    { id: "m3", time: 6, kind: "work_completed", actorId: "resident-fern", siteId: "garden:6,16" },
  ];
  const graph = { bridgeOpen: false, connected: true, nodes: 12, edges: 18, summary: "detour available" };
  const timelineFor = (stock) => [
    { simTime: 0, credits: { storeCargoTotal: stock[0], storeAvailableTotal: stock[0], storeCommittedTotal: 0, "produced:food": 0, "delivered:food": 0 }, storeStock: [], graph },
    { simTime: 2, credits: { storeCargoTotal: stock[1], storeAvailableTotal: stock[1], storeCommittedTotal: 0, "produced:food": 1, "delivered:food": 1 }, storeStock: [], graph },
    { simTime: 5, credits: { storeCargoTotal: stock[2], storeAvailableTotal: stock[2], storeCommittedTotal: 0, "produced:food": 1, "delivered:food": 1 }, storeStock: [], graph },
    { simTime: 8, credits: { storeCargoTotal: stock[3], storeAvailableTotal: stock[3], storeCommittedTotal: 0, "produced:food": 2, "delivered:food": 2 }, storeStock: [], graph },
  ];
  const macro = buildMatchedMacroWindows({
    treatmentEvents: events,
    controlEvents: [events[0]],
    treatmentTimeline: timelineFor([2, 2, 2, 3]),
    controlTimeline: timelineFor([2, 2, 2, 2]),
    early: { startSim: 0, endSim: 2 },
    late: { startSim: 5, endSim: 8 },
    siteKinds: { "garden:6,16": "garden", "store:13,14": "store" },
  });
  assert.equal(macro.early.startSim, 0);
  assert.equal(macro.early.endSim, 2);
  assert.equal(macro.late.startSim, 5);
  assert.equal(macro.late.endSim, 8);
  assert.equal(macro.early.treatment.work.total.value, 1);
  assert.equal(macro.early.control.work.total.value, 1);
  assert.equal(macro.late.treatment.work.total.value, 1);
  assert.equal(macro.late.control.work.total.value, 0);
  assert.equal(macro.late.difference.workCompleted.value, 1);
  assert.equal(macro.late.difference.stockStoredTotal.value, 1);
  assert.equal(macro.late.treatment.work.sites[0].share.value, 1);
  assert.equal(macro.late.control.work.topSiteShare.value, null);
  assert.equal(macro.late.control.work.topSiteShare.unavailableReason, "no_work_completed_events");
  assert.equal(macro.late.treatment.availability.pathAvailable, true);
  assert.equal(macro.late.treatment.availability.graph.connected, true);
  assert.equal(macro.late.difference.pathAvailability.differs, false);
  assert.equal(macro.late.treatment.actualJourneys.travelStarted.value, 0);
  assert.equal(macro.late.treatment.actualJourneys.routeChanged.value, 0);
  assert.deepEqual(macro.late.treatment.actualJourneys.routeEvents, []);
  assert.equal("compositeScore" in macro, false);

  const adopted = buildMatchedMacroWindows({
    treatmentEvents: [
      ...events,
      { id: "j1", time: 6.1, kind: "travel_started", actorId: "resident-fern" },
      { id: "j2", time: 6.2, kind: "route_changed", actorId: "resident-fern", nodeId: "cell:10,19" },
    ],
    controlEvents: events,
    treatmentTimeline: timelineFor([2, 2, 2, 3]),
    controlTimeline: timelineFor([2, 2, 2, 2]),
    early: { startSim: 0, endSim: 2 },
    late: { startSim: 5, endSim: 8 },
    siteKinds: { "garden:6,16": "garden", "store:13,14": "store" },
  });
  assert.equal(adopted.late.treatment.availability.pathAvailable, true);
  assert.equal(adopted.late.treatment.actualJourneys.travelStarted.value, 1);
  assert.equal(adopted.late.treatment.actualJourneys.routeChanged.value, 1);
  assert.equal(adopted.late.treatment.actualJourneys.routeEvents.length, 1);
  assert.equal(adopted.late.control.actualJourneys.travelStarted.value, 0);
  assert.equal(adopted.late.difference.pathAvailability.differs, false);

  const missing = buildMatchedMacroWindows({
    treatmentEvents: events,
    controlEvents: events,
    treatmentTimeline: [],
    controlTimeline: [],
    early: { startSim: 0, endSim: 2 },
    late: { startSim: 5, endSim: 8 },
  });
  assert.equal(missing.early.treatment.stock.storedTotal.value, null);
  assert.equal(
    missing.early.treatment.stock.storedTotal.unavailableReason,
    "timeline_sample_missing_at_window_end"
  );
  assert.equal(missing.early.treatment.work.total.value, 1);
  assert.equal(missing.early.treatment.availability.pathAvailable, null);
  assert.equal(
    missing.early.treatment.availability.unavailableReason,
    "timeline_sample_missing_at_window_end"
  );
  assert.equal(missing.late.difference.stockStoredTotal.value, null);
  assert.equal(
    missing.late.difference.stockStoredTotal.unavailableReason,
    "timeline_sample_missing_at_window_end"
  );
});

test("viewer comprehension protocol requires viewers and stays unmeasured by default", () => {
  const comprehension = createUnmeasuredViewerComprehension();
  assert.equal(comprehension.protocolId, UNLABELED_CLIP_PROTOCOL.id);
  assert.equal(comprehension.status, "not_measured");
  assert.equal(comprehension.viewerCount, null);
  assert.match(comprehension.unavailableReason, /viewers/i);
  assert.ok(UNLABELED_CLIP_PROTOCOL.questions.length >= 3);
  assert.match(UNLABELED_CLIP_PROTOCOL.recording, /no captions/i);
  assert.match(UNLABELED_CLIP_PROTOCOL.scoring, /verbatim/i);
});

test("validation rejects composite scores, missing pair metadata, framing gaps and unsupported comprehension claims", () => {
  const composite = validReport();
  composite.compositeScore = 0.9;
  const compositeResult = validateVillageProofReport(composite);
  assert.ok(compositeResult.failures.some((failure) => failure.includes("composite score")));

  const noLayout = validReport();
  delete noLayout.reproducibility.layout.fingerprint;
  assert.ok(
    validateVillageProofReport(noLayout).failures.some((failure) =>
      failure.includes("layout fingerprint")
    )
  );

  const noCommand = validReport();
  noCommand.reproducibility.commands = [];
  assert.ok(
    validateVillageProofReport(noCommand).failures.some((failure) =>
      failure.includes("no treatment commands")
    )
  );

  const hiddenAction = validReport();
  hiddenAction.subjectFraming.actionFraming.captures.find(
    (entry) => entry.id === "repair-work"
  ).status = "subject_occluded";
  assert.ok(
    validateVillageProofReport(hiddenAction).failures.some((failure) =>
      failure.includes("action capture repair-work")
    )
  );

  const unframedConsequence = validReport();
  unframedConsequence.subjectFraming.consequenceFraming.captures.find(
    (entry) => entry.id === "bridge-repaired"
  ).framed = false;
  assert.ok(
    validateVillageProofReport(unframedConsequence).failures.some((failure) =>
      failure.includes("consequence capture bridge-repaired")
    )
  );

  const noProtocol = validReport();
  delete noProtocol.unlabeledClipProtocol;
  assert.ok(
    validateVillageProofReport(noProtocol).failures.some((failure) =>
      failure.includes("unlabeled clip protocol")
    )
  );

  const oneViewer = validReport();
  oneViewer.viewerComprehension = {
    protocolId: UNLABELED_CLIP_PROTOCOL.id,
    status: "measured",
    viewerCount: 1,
    viewerResults: [{ answers: ["changed"] }],
  };
  assert.ok(
    validateVillageProofReport(oneViewer).failures.some((failure) =>
      failure.includes("at least two viewers")
    )
  );

  const missingMacro = validReport();
  delete missingMacro.macro.windows.late;
  assert.ok(
    validateVillageProofReport(missingMacro).failures.some((failure) =>
      failure.includes("late matched window")
    )
  );

  const noReason = validReport();
  noReason.macro.windows.early.treatment.stock.storedTotal = {
    value: null,
    unit: "units",
  };
  assert.ok(
    validateVillageProofReport(noReason).failures.some((failure) =>
      failure.includes("null without an unavailableReason")
    )
  );
});


test("layout-specific storage keys and alternate-path damage/reload claims are explicit", () => {
  assert.equal(villageStorageKeyForLayout("cliffside-harbor"), VILLAGE_STORAGE_KEY);
  assert.equal(villageStorageKeyForLayout("unknown"), VILLAGE_STORAGE_KEY);

  const report = validReport();
  report.mapEdits.damage.after.connected = true;
  report.phases.damageRepair.after.connected = true;
  report.demolition.edit.after.connected = true;
  report.demolition.reload.crossingRemainsClosed = true;
  report.phases.baseline.damageResponse.canceledTaskCount = 0;
  report.phases.baseline.damageResponse.siteWaitingCount = 0;
  report.phases.baseline.damageResponse.routeChangedCount = 0;
  report.phases.baseline.damageResponse.routeInvalidatedCount = 0;
  report.phases.baseline.damageResponse.events = { routeChanged: 0, routeInvalidated: 0 };
  report.phases.baseline.damageResponse.alternatePathAvailable = true;
  const accepted = validateVillageProofReport(report);
  assert.deepEqual(accepted.failures, []);

  const noAlternate = validReport();
  noAlternate.phases.baseline.damageResponse.canceledTaskCount = 0;
  noAlternate.phases.baseline.damageResponse.siteWaitingCount = 0;
  noAlternate.phases.baseline.damageResponse.routeChangedCount = 0;
  noAlternate.phases.baseline.damageResponse.routeInvalidatedCount = 0;
  noAlternate.phases.baseline.damageResponse.events = {};
  noAlternate.phases.baseline.damageResponse.alternatePathAvailable = false;
  assert.ok(
    validateVillageProofReport(noAlternate).failures.some((failure) =>
      failure.includes("no alternate path was explicitly reported")
    )
  );
});
