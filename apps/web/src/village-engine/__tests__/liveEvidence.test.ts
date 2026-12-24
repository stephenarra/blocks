import { describe, expect, it } from "vitest";

import {
  classifyLiveVisibility,
  collectLiveEvidenceIdentities,
  summarizeLiveEvidenceObservation,
  summarizeLiveVisibility,
  validateLiveVisualProofReport,
  type LiveEvidenceCamera,
  type LiveEvidenceIdentity,
  type LiveSubjectVisibilityEvidence,
  type LiveVisualProofCaptureEvidence,
  type LiveVisualProofReport,
} from "../liveEvidence";

const VIEWPORT = { width: 1280, height: 800 };

const CAMERA: LiveEvidenceCamera = {
  focus: "overview",
  position: { x: 0, y: 10, z: 10 },
  target: { x: 0, y: 0, z: 0 },
  yaw: 0.62,
  pitch: 0.65,
  distance: 14,
  fov: 38,
  viewport: VIEWPORT,
  viewOffsetY: 0,
};

function clearSubject(): LiveSubjectVisibilityEvidence {
  return classifyLiveVisibility({
    id: "village-resident:west-1",
    kind: "resident",
    label: "Village resident West 1",
    identity: {
      key: "resident:west-1",
      kind: "resident",
      simAgentId: "west-1",
      name: "West 1",
      species: "otter",
      roles: ["village"],
      sites: ["village"],
    },
    worldPosition: { x: 0, y: 1, z: 0 },
    cameraPosition: CAMERA.position,
    ndc: { x: 0, y: 0, z: 0.5 },
    viewport: VIEWPORT,
    subjectVisible: true,
    inFront: true,
    occlusion: "clear",
  });
}

function identity(): LiveEvidenceIdentity {
  return {
    key: "resident:west-1",
    kind: "resident",
    simAgentId: "west-1",
    name: "West 1",
    species: "otter",
    roles: ["village"],
    sites: ["village"],
  };
}

function makeCapture(
  overrides: Partial<LiveVisualProofCaptureEvidence> = {}
): LiveVisualProofCaptureEvidence {
  const visibility = [clearSubject()];
  return {
    id: "village-delivery",
    label: "Village delivery",
    view: "overview",
    milestone: "village-delivery",
    simTime: 9.5,
    wallMs: 1200,
    preset: "cliffside-harbor",
    simSpeed: 0,
    camera: CAMERA,
    identities: [identity()],
    visibility,
    visibilitySummary: summarizeLiveVisibility(visibility),
    observation: {
      elapsedSeconds: 9.5,
      seed: 42,
      layout: "cliffside-harbor",
      preset: "cliffside-harbor",
      simSpeed: 0,
      bridgeOpen: true,
      residents: [
        {
          id: "west-1",
          name: "West 1",
          species: "otter",
          activity: "working",
          moving: false,
          workSiteId: "garden:6,16",
          workAction: "garden",
          waiting: false,
          onBridge: false,
        },
      ],
      deliveries: 1,
      workSites: [
        {
          id: "garden:6,16",
          kind: "garden",
          label: "Garden",
          active: true,
          waiting: false,
          progress: 0.4,
          workerIds: ["west-1"],
          blockedReason: null,
        },
      ],
      opportunities: [],
      traceCount: 1,
    },
    performance: {
      perf: { fps: 30, frameMs: 33 },
      renderer: { drawCalls: 100, triangles: 5000 },
      quality: { tier: "high" },
      frameTiming: { fixedSteps: 1 },
    },
    screenshot: {
      file: ".village-proof/visual-proof/overview-village-delivery.png",
      bytes: 1000,
      exists: true,
      width: 1280,
      height: 800,
      hudHidden: true,
      hudHiddenVerified: true,
      pngSignatureOk: true,
    },
    trace: [
      {
        id: "trace:1",
        time: 0.02,
        kind: "task_assigned",
        actorId: "west-1",
        siteId: "garden:6,16",
      },
    ],
    traceCount: 1,
    ...overrides,
  };
}

function makeReport(
  overrides: Partial<LiveVisualProofReport> = {}
): LiveVisualProofReport {
  return {
    generatedAt: "2026-12-21T00:00:00.000Z",
    url: "http://localhost:3000/village",
    viewport: VIEWPORT,
    preset: "cliffside-harbor",
    renderer: { drawCalls: 100 },
    traceEnabled: true,
    captures: [makeCapture()],
    trace: [
      {
        id: "trace:1",
        time: 0.02,
        kind: "task_assigned",
        actorId: "west-1",
        siteId: "garden:6,16",
      },
    ],
    consoleErrors: [],
    pageErrors: [],
    ...overrides,
  };
}

describe("live camera visibility evidence", () => {
  it("marks only an on-screen visible subject with a clear probe as visible", () => {
    const evidence = clearSubject();
    expect(evidence.visibility).toBe("clear");
    expect(evidence.visible).toBe(true);
    expect(evidence.occlusion).toBe("clear");
    expect(evidence.onScreen).toBe(true);
    expect(evidence.inFront).toBe(true);
    expect(evidence.recognizable).toBe("unknown");
    expect(evidence.screen).toEqual({ x: 640, y: 400 });
  });

  it("keeps occlusion unknown for off-camera, hidden and unprobed subjects", () => {
    const offScreen = classifyLiveVisibility({
      id: "off",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: { x: 1.3, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: true,
      inFront: true,
      occlusion: "clear",
    });
    expect(offScreen.visibility).toBe("off_camera");
    expect(offScreen.visible).toBe(false);
    expect(offScreen.occlusion).toBe("unknown");
    expect(offScreen.onScreen).toBe(false);
    expect(offScreen.reason).toBe("outside viewport");

    const behind = classifyLiveVisibility({
      id: "behind",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: { x: 0, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: true,
      inFront: false,
      occlusion: "clear",
    });
    expect(behind.visibility).toBe("off_camera");
    expect(behind.occlusion).toBe("unknown");
    expect(behind.reason).toBe("behind camera");

    const hidden = classifyLiveVisibility({
      id: "hidden",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: { x: 0, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: false,
      inFront: true,
      occlusion: "clear",
    });
    expect(hidden.visibility).toBe("hidden");
    expect(hidden.visible).toBe(false);
    expect(hidden.occlusion).toBe("unknown");
    expect(hidden.onScreen).toBe(true);
    expect(hidden.reason).toBe("subject hidden");

    const unprobed = classifyLiveVisibility({
      id: "unprobed",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: { x: 0, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: true,
      inFront: true,
      occlusion: "unknown",
      occlusionReason: "raycast unavailable",
    });
    expect(unprobed.visibility).toBe("unknown");
    expect(unprobed.visible).toBe(false);
    expect(unprobed.occlusion).toBe("unknown");
    expect(unprobed.reason).toBe("raycast unavailable");

    const occluded = classifyLiveVisibility({
      id: "occluded",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: { x: 0, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: true,
      inFront: true,
      occlusion: "occluded",
      occluder: "harbor-crane",
    });
    expect(occluded.visibility).toBe("occluded");
    expect(occluded.visible).toBe(false);
    expect(occluded.occlusion).toBe("occluded");
    expect(occluded.occluder).toBe("harbor-crane");
    expect(occluded.reason).toContain("harbor-crane");
  });

  it("reports missing projection/camera as unknown rather than guessing", () => {
    const missingNdc = classifyLiveVisibility({
      id: "no-ndc",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: null,
      viewport: VIEWPORT,
      subjectVisible: true,
      occlusion: "clear",
    });
    expect(missingNdc.visibility).toBe("unknown");
    expect(missingNdc.occlusion).toBe("unknown");
    expect(missingNdc.visible).toBe(false);
    expect(missingNdc.reason).toBe("missing camera projection");

    const missingCamera = classifyLiveVisibility({
      id: "no-camera",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: null,
      ndc: { x: 0, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: true,
      occlusion: "clear",
    });
    expect(missingCamera.visibility).toBe("unknown");
    expect(missingCamera.occlusion).toBe("unknown");
    expect(missingCamera.distance).toBeNull();
    expect(missingCamera.screen).not.toBeNull();
  });

  it("summarizes visibility without folding unknown occlusion into visible", () => {
    const subjects = [
      clearSubject(),
      classifyLiveVisibility({
        id: "unknown",
        kind: "actor",
        worldPosition: { x: 0, y: 1, z: 0 },
        cameraPosition: CAMERA.position,
        ndc: { x: 0, y: 0, z: 0.5 },
        viewport: VIEWPORT,
        subjectVisible: true,
        occlusion: "unknown",
      }),
      classifyLiveVisibility({
        id: "off",
        kind: "actor",
        worldPosition: { x: 0, y: 1, z: 0 },
        cameraPosition: CAMERA.position,
        ndc: { x: 2, y: 0, z: 0.5 },
        viewport: VIEWPORT,
        subjectVisible: true,
        occlusion: "clear",
      }),
    ];
    expect(summarizeLiveVisibility(subjects)).toEqual({
      total: 3,
      clear: 1,
      occluded: 0,
      offCamera: 1,
      hidden: 0,
      unknown: 1,
      occlusionUnknown: 2,
    });
  });
});

describe("live evidence identities and observation", () => {
  it("deduplicates resident identities across residents, work sites, opportunities and visibility", () => {
    const identities = collectLiveEvidenceIdentities({
      residents: [
        {
          id: "west-1",
          name: "Pip",
          species: "otter",
          activity: "working",
          workSiteId: "garden:6,16",
          workAction: "garden",
        },
        {
          id: "east-2",
          name: "Bracken",
          species: "badger",
          activity: "working",
          workSiteId: "bridge:10,15",
          workAction: "repair",
        },
      ],
      workSites: [
        {
          id: "garden:6,16",
          kind: "garden",
          label: "Garden",
          active: true,
          workerIds: ["west-1"],
        },
        {
          id: "bridge:10,15",
          kind: "bridge",
          label: "Bridge",
          active: true,
          workerIds: ["east-2"],
        },
      ],
      opportunities: [
        {
          kind: "crossing",
          siteId: "project:13,8",
          placementId: "bridge:13,8",
          label: "Crossing",
          active: true,
          workerIds: ["east-2"],
        },
      ],
      visibility: {
        subjects: [
          {
            identity: {
              key: "resident:west-1",
              kind: "resident",
              simAgentId: "west-1",
              roles: ["garden"],
              sites: ["garden:6,16"],
            },
          },
          {
            identity: {
              key: "prop:lantern",
              kind: "prop",
              name: "Lantern",
            },
          },
        ],
      },
    });

    const west = identities.find(
      (entry) => entry.simAgentId === "west-1"
    );
    expect(west).toBeDefined();
    expect(west?.name).toBe("Pip");
    expect(west?.species).toBe("otter");
    expect(west?.roles).toEqual(
      expect.arrayContaining([
        "garden",
        "working",
        "work:garden:6,16",
        "workSite:garden",
      ])
    );
    expect(west?.sites).toEqual(
      expect.arrayContaining(["garden:6,16"])
    );
    const east = identities.find(
      (entry) => entry.simAgentId === "east-2"
    );
    expect(east?.roles).toEqual(
      expect.arrayContaining([
        "working",
        "work:bridge:10,15",
        "workSite:bridge",
        "opportunity:crossing",
      ])
    );
    expect(east?.sites).toEqual(
      expect.arrayContaining(["bridge:10,15", "project:13,8"])
    );
    const lantern = identities.find(
      (entry) => entry.key === "prop:lantern"
    );
    expect(lantern).toBeDefined();
    expect(lantern?.kind).toBe("prop");
    expect(
      identities.filter((entry) => entry.simAgentId === "west-1")
    ).toHaveLength(1);
    expect(
      identities.filter((entry) => entry.simAgentId === "east-2")
    ).toHaveLength(1);
  });

  it("summarizes village observations for capture reports", () => {
    const observation = summarizeLiveEvidenceObservation({
      seed: 42,
      layout: "cliffside-harbor",
      preset: "cliffside-harbor",
      simTime: 12.5,
      simSpeed: 0,
      bridgeOpen: true,
      deliveries: 2,
      residents: [
        {
          id: "west-1",
          name: "Pip",
          species: "otter",
          activity: "working",
          moving: false,
          workSiteId: "garden:6,16",
          workAction: "garden",
          waiting: false,
          onBridge: false,
        },
      ],
      workSites: [
        {
          id: "garden:6,16",
          kind: "garden",
          label: "Cabbage bed",
          active: true,
          waiting: false,
          progress: 0.5,
          workerIds: ["west-1"],
          blockedReason: null,
        },
      ],
      opportunities: [
        {
          kind: "crossing",
          siteId: "project:13,8",
          placementId: "bridge:13,8",
          label: "Crossing",
          progress: 0.2,
          active: true,
          completed: false,
          workerIds: ["west-1"],
        },
      ],
      trace: [{ id: "trace:1" }, { id: "trace:2" }],
    });
    expect(observation).toMatchObject({
      elapsedSeconds: 12.5,
      seed: 42,
      layout: "cliffside-harbor",
      preset: "cliffside-harbor",
      simSpeed: 0,
      bridgeOpen: true,
      deliveries: 2,
      traceCount: 2,
    });
    expect(observation.residents[0]).toEqual({
      id: "west-1",
      name: "Pip",
      species: "otter",
      activity: "working",
      moving: false,
      workSiteId: "garden:6,16",
      workAction: "garden",
      waiting: false,
      onBridge: false,
    });
    expect(observation.workSites[0]).toEqual({
      id: "garden:6,16",
      kind: "garden",
      label: "Cabbage bed",
      active: true,
      waiting: false,
      progress: 0.5,
      workerIds: ["west-1"],
      blockedReason: null,
    });
    expect(observation.opportunities[0]).toEqual({
      kind: "crossing",
      siteId: "project:13,8",
      placementId: "bridge:13,8",
      label: "Crossing",
      progress: 0.2,
      active: true,
      completed: false,
      workerIds: ["west-1"],
    });

    const nested = summarizeLiveEvidenceObservation({
      observation: {
        timeSeconds: 3.5,
        deliveries: 1,
        residents: [
          { id: "east-2", name: "Bracken", species: "badger" },
        ],
        workSites: [
          { id: "bridge:10,15", kind: "bridge", workerIds: ["east-2"] },
        ],
        opportunities: [{ siteId: "project:13,8", kind: "crossing" }],
        graph: { bridgeOpen: false },
      },
    });
    expect(nested).toMatchObject({
      elapsedSeconds: 3.5,
      deliveries: 1,
      bridgeOpen: false,
      seed: null,
      layout: null,
      preset: null,
    });
    expect(nested.residents[0]).toMatchObject({
      id: "east-2",
      name: "Bracken",
      species: "badger",
      activity: null,
      moving: false,
    });
    expect(nested.workSites[0]).toMatchObject({
      id: "bridge:10,15",
      kind: "bridge",
      workerIds: ["east-2"],
    });
    expect(nested.opportunities[0]).toMatchObject({
      kind: "crossing",
      siteId: "project:13,8",
    });
  });
});

describe("strict live visual proof validation", () => {
  it("accepts complete evidence and serializes cleanly", () => {
    const report = makeReport();
    const result = validateLiveVisualProofReport(report, {
      expectedCaptureIds: ["village-delivery"],
      requireTrace: true,
      requireVisibleSubject: true,
      requireZeroErrors: true,
    });
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("fails when screenshots or HUD-hidden proof are missing", () => {
    expect(
      validateLiveVisualProofReport(
        makeReport({ captures: [makeCapture({ screenshot: null })] })
      ).failures.join("\n")
    ).toContain("missing screenshot evidence");

    const hiddenFailed = validateLiveVisualProofReport(
      makeReport({
        captures: [
          makeCapture({
            screenshot: {
              ...makeCapture().screenshot!,
              hudHiddenVerified: false,
            },
          }),
        ],
      })
    );
    expect(hiddenFailed.ok).toBe(false);
    expect(hiddenFailed.failures.join("\n")).toContain(
      "HUD-hidden state was not verified"
    );

    const emptyFile = validateLiveVisualProofReport(
      makeReport({
        captures: [
          makeCapture({
            screenshot: {
              ...makeCapture().screenshot!,
              exists: false,
              bytes: 0,
            },
          }),
        ],
      })
    );
    expect(emptyFile.failures.join("\n")).toContain("screenshot file missing");
    expect(emptyFile.failures.join("\n")).toContain("screenshot is empty");
  });

  it("fails when camera, identity, visibility or performance evidence is missing", () => {
    expect(
      validateLiveVisualProofReport(
        makeReport({ captures: [makeCapture({ camera: null })] })
      ).failures.join("\n")
    ).toContain("missing camera evidence");

    const wrongFocus = validateLiveVisualProofReport(
      makeReport({
        captures: [
          makeCapture({
            view: "overview",
            camera: { ...CAMERA, focus: "gameplay" },
          }),
        ],
      })
    );
    expect(wrongFocus.failures.join("\n")).toContain(
      "camera focus gameplay does not match view overview"
    );

    expect(
      validateLiveVisualProofReport(
        makeReport({ captures: [makeCapture({ identities: [] })] })
      ).failures.join("\n")
    ).toContain("missing identity evidence");

    expect(
      validateLiveVisualProofReport(
        makeReport({ captures: [makeCapture({ visibility: [] })] })
      ).failures.join("\n")
    ).toContain("missing camera visibility evidence");

    expect(
      validateLiveVisualProofReport(
        makeReport({
          captures: [
            makeCapture({
              performance: {
                perf: null,
                renderer: null,
                quality: null,
                frameTiming: null,
              },
            }),
          ],
        })
      ).failures.join("\n")
    ).toContain("missing perf snapshot");
  });

  it("rejects contradictory visibility/occlusion evidence", () => {
    const inconsistent = {
      ...clearSubject(),
      visibility: "unknown",
      occlusion: "unknown",
      visible: true,
      onScreen: true,
    } as LiveSubjectVisibilityEvidence;
    const result = validateLiveVisualProofReport(
      makeReport({ captures: [makeCapture({ visibility: [inconsistent] })] })
    );
    expect(result.ok).toBe(false);
    expect(result.failures.join("\n")).toContain(
      "visible flag contradicts visibility"
    );

    const offScreenClear = {
      ...clearSubject(),
      onScreen: false,
    } as LiveSubjectVisibilityEvidence;
    const offResult = validateLiveVisualProofReport(
      makeReport({ captures: [makeCapture({ visibility: [offScreenClear] })] })
    );
    expect(offResult.failures.join("\n")).toContain(
      "off-screen subject cannot be clear/occluded"
    );
  });

  it("fails on missing trace, expected captures, duplicates and page errors", () => {
    expect(
      validateLiveVisualProofReport(
        makeReport({ traceEnabled: false })
      ).failures.join("\n")
    ).toContain("simulator trace was not enabled");

    expect(
      validateLiveVisualProofReport(
        makeReport({ trace: [] })
      ).failures.join("\n")
    ).toContain("missing simulator trace evidence");

    expect(
      validateLiveVisualProofReport(
        makeReport({
          captures: [makeCapture({ trace: [], traceCount: 0 })],
        })
      ).failures.join("\n")
    ).toContain("missing per-capture trace evidence");

    const missingExpected = validateLiveVisualProofReport(makeReport(), {
      expectedCaptureIds: ["village-delivery", "harbor-work"],
    });
    expect(missingExpected.failures).toContain(
      "missing expected capture: harbor-work"
    );

    const duplicate = validateLiveVisualProofReport(
      makeReport({ captures: [makeCapture(), makeCapture()] })
    );
    expect(duplicate.failures.join("\n")).toContain("duplicate capture id");

    const errors = validateLiveVisualProofReport(
      makeReport({
        consoleErrors: ["boom"],
        pageErrors: ["WebGL context lost"],
      })
    );
    expect(errors.failures).toContain("console error: boom");
    expect(errors.failures).toContain("page error: WebGL context lost");
  });

  it("accepts the same milestone captured in two explicit views with view-scoped ids", () => {
    const harborTrace = [
      {
        id: "trace:1",
        time: 0.02,
        kind: "task_assigned",
        actorId: "west-1",
        siteId: "bridge:10,15",
      },
      {
        id: "trace:2",
        time: 1.08,
        kind: "travel_arrived",
        actorId: "west-1",
        siteId: "bridge:10,15",
        causeId: "trace:1",
      },
    ];
    const harborCapture = (view: string) =>
      makeCapture({
        id: `${view}:harbor-work`,
        view,
        milestone: "harbor-work",
        camera: {
          ...CAMERA,
          focus: "overview",
        },
        identities: [
          {
            key: "resident:west-1",
            kind: "resident",
            simAgentId: "west-1",
            name: "West 1",
            species: "otter",
            roles: ["harbor"],
            sites: ["bridge:10,15"],
          },
        ],
        observation: {
          elapsedSeconds: 9.5,
          seed: 42,
          layout: "cliffside-harbor",
          preset: "cliffside-harbor",
          simSpeed: 0,
          bridgeOpen: true,
          residents: [
            {
              id: "west-1",
              name: "West 1",
              species: "otter",
              activity: "working",
              moving: false,
              workSiteId: "bridge:10,15",
              workAction: "repair",
              waiting: false,
              onBridge: false,
            },
          ],
          deliveries: 0,
          workSites: [
            {
              id: "bridge:10,15",
              kind: "bridge",
              label: "Bridge",
              active: true,
              waiting: false,
              progress: 0.5,
              workerIds: ["west-1"],
              blockedReason: null,
            },
          ],
          opportunities: [],
          traceCount: harborTrace.length,
        },
        trace: harborTrace,
        traceCount: harborTrace.length,
      });
    const report = makeReport({
      captures: [harborCapture("gameplay"), harborCapture("overview")],
      trace: harborTrace,
    });
    const result = validateLiveVisualProofReport(report, {
      expectedCaptureIds: ["gameplay:harbor-work", "overview:harbor-work"],
      requireTrace: true,
      requireVisibleSubject: true,
      requireZeroErrors: true,
    });
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);

    const duplicateViewMilestone = validateLiveVisualProofReport({
      ...report,
      captures: [
        harborCapture("overview"),
        {
          ...harborCapture("overview"),
          id: "overview:harbor-work-copy",
        },
      ],
    });
    expect(duplicateViewMilestone.ok).toBe(false);
    expect(duplicateViewMilestone.failures.join("\n")).toContain(
      "duplicate view/milestone capture: overview:harbor-work"
    );
  });

  it("requires trace events to match captured residents and work sites", () => {
    const mismatched = validateLiveVisualProofReport(
      makeReport({
        captures: [
          makeCapture({
            trace: [
              {
                id: "trace:1",
                time: 0.02,
                kind: "task_assigned",
                actorId: "east-9",
                siteId: "garden:6,16",
              },
            ],
          }),
        ],
      })
    );
    expect(mismatched.ok).toBe(false);
    expect(mismatched.failures.join("\n")).toContain(
      "trace evidence has no resident event matching captured residents"
    );

    const workSiteCapture = makeCapture({
      identities: [
        {
          key: "resident:west-1",
          kind: "resident",
          simAgentId: "west-1",
          name: "West 1",
          species: "otter",
          roles: ["harbor"],
          sites: ["bridge:10,15"],
        },
      ],
      observation: {
        elapsedSeconds: 9.5,
        seed: 42,
        layout: "cliffside-harbor",
        preset: "cliffside-harbor",
        simSpeed: 0,
        bridgeOpen: true,
        residents: [
          {
            id: "west-1",
            name: "West 1",
            species: "otter",
            activity: "working",
            moving: false,
            workSiteId: "bridge:10,15",
            workAction: "repair",
            waiting: false,
            onBridge: false,
          },
        ],
        deliveries: 0,
        workSites: [
          {
            id: "bridge:10,15",
            kind: "bridge",
            label: "Bridge",
            active: true,
            waiting: false,
            progress: 0.5,
            workerIds: ["west-1"],
            blockedReason: null,
          },
        ],
        opportunities: [],
        traceCount: 1,
      },
      trace: [
        {
          id: "trace:1",
          time: 0.02,
          kind: "task_assigned",
          actorId: "west-1",
          siteId: "garden:6,16",
        },
      ],
    });
    const wrongSite = validateLiveVisualProofReport(
      makeReport({ captures: [workSiteCapture], trace: workSiteCapture.trace })
    );
    expect(wrongSite.ok).toBe(false);
    expect(wrongSite.failures.join("\n")).toContain(
      "trace evidence has no work site event matching captured site bridge:10,15"
    );

    const future = validateLiveVisualProofReport(
      makeReport({
        captures: [
          makeCapture({
            simTime: 1,
            trace: [
              {
                id: "trace:1",
                time: 2,
                kind: "task_assigned",
                actorId: "west-1",
                siteId: "garden:6,16",
              },
            ],
          }),
        ],
      })
    );
    expect(future.ok).toBe(false);
    expect(future.failures.join("\n")).toContain(
      "trace evidence has no resident event matching captured residents"
    );

    const malformed = validateLiveVisualProofReport(
      makeReport({
        captures: [
          makeCapture({
            trace: [{ tick: 1 }],
          }),
        ],
      })
    );
    expect(malformed.ok).toBe(false);
    expect(malformed.failures.join("\n")).toContain("trace event #0 missing id");
  });

  it("validates captured workers against the exact village work-site id", () => {
    const workSiteCapture = (options: {
      workSiteId: string;
      traceSiteId: string;
      traceAt?: number;
      simTime?: number;
    }): LiveVisualProofCaptureEvidence => {
      const traceAt = options.traceAt ?? 5.02;
      const simTime = options.simTime ?? 9.5;
      return makeCapture({
        simTime,
        identities: [
          {
            key: "resident:west-1",
            kind: "resident",
            simAgentId: "west-1",
            name: "West 1",
            species: "otter",
            roles: ["harbor"],
            sites: [options.workSiteId],
          },
        ],
        observation: {
          elapsedSeconds: simTime,
          seed: 42,
          layout: "cliffside-harbor",
          preset: "cliffside-harbor",
          simSpeed: 0,
          bridgeOpen: true,
          residents: [
            {
              id: "west-1",
              name: "West 1",
              species: "otter",
              activity: "working",
              moving: false,
              workSiteId: options.workSiteId,
              workAction: "work",
              waiting: false,
              onBridge: false,
            },
          ],
          deliveries: 0,
          workSites: [
            {
              id: options.workSiteId,
              kind: "garden",
              label: "Garden",
              active: true,
              waiting: false,
              progress: 0.5,
              workerIds: ["west-1"],
              blockedReason: null,
            },
          ],
          opportunities: [],
          traceCount: 1,
        },
        trace: [
          {
            id: "trace:1",
            time: traceAt,
            kind: "work_started",
            actorId: "west-1",
            siteId: options.traceSiteId,
          },
        ],
        traceCount: 1,
      });
    };
    const validate = (capture: LiveVisualProofCaptureEvidence) =>
      validateLiveVisualProofReport(
        makeReport({ captures: [capture], trace: capture.trace })
      );

    // Exact explicit work-site id matches its trace event.
    const exact = validate(
      workSiteCapture({
        workSiteId: "garden:10,10",
        traceSiteId: "garden:10,10",
      })
    );
    expect(exact.ok).toBe(true);
    expect(exact.failures).toEqual([]);

    // A site-kind event cannot stand in for an explicit work-site id.
    const kindForExplicit = validate(
      workSiteCapture({
        workSiteId: "garden:10,10",
        traceSiteId: "garden",
      })
    );
    expect(kindForExplicit.ok).toBe(false);
    expect(kindForExplicit.failures.join("\n")).toContain(
      "trace evidence has no work site event matching captured site garden:10,10"
    );

    // A different same-kind work-site id is rejected.
    const otherWorkplace = validate(
      workSiteCapture({
        workSiteId: "garden:10,10",
        traceSiteId: "garden:12,12",
      })
    );
    expect(otherWorkplace.ok).toBe(false);

    // Work sites with no assigned workers do not require a trace event.
    const idleCapture = makeCapture({
      observation: {
        ...(makeCapture().observation as Record<string, unknown>),
        workSites: [
          {
            id: "garden:10,10",
            kind: "garden",
            label: "Garden",
            active: false,
            waiting: true,
            progress: 0,
            workerIds: [],
            blockedReason: "no route",
          },
        ],
      },
    });
    expect(validate(idleCapture).ok).toBe(true);
  });

  it("can require at least one unobstructed subject visible to camera", () => {
    const unknownOnly = classifyLiveVisibility({
      id: "unknown",
      kind: "actor",
      worldPosition: { x: 0, y: 1, z: 0 },
      cameraPosition: CAMERA.position,
      ndc: { x: 0, y: 0, z: 0.5 },
      viewport: VIEWPORT,
      subjectVisible: true,
      occlusion: "unknown",
    });
    const report = makeReport({
      captures: [
        makeCapture({
          visibility: [unknownOnly],
          visibilitySummary: summarizeLiveVisibility([unknownOnly]),
        }),
      ],
    });
    expect(
      validateLiveVisualProofReport(report, { requireVisibleSubject: true })
        .failures.join("\n")
    ).toContain("no unobstructed subject visible to camera");
    expect(
      validateLiveVisualProofReport(report, { requireVisibleSubject: false }).ok
    ).toBe(true);
  });
});
