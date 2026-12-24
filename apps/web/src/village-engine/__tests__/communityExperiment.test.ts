import { describe, expect, it } from "vitest";

import {
  runVillageCommunityExperiment,
  runVillageCommunitySmallerFixtureAudit,
  formatVillageCommunityReport,
  type VillageCommunityLayoutReport,
} from "../communityExperiment";

function okLayout(
  result: ReturnType<typeof runVillageCommunityExperiment>,
  layoutId: "cliffside-harbor"
): VillageCommunityLayoutReport {
  const layout = result.layouts.find((entry) => entry.layout === layoutId);
  expect(layout, `missing ${layoutId} report`).toBeDefined();
  if (!layout) {
    throw new Error(`${layoutId} unavailable: no report`);
  }
  if (layout.status !== "ok") {
    throw new Error(`${layoutId} unavailable: ${layout.unavailableReason}`);
  }
  return layout;
}

function cargoTotal(cargo: Readonly<Record<string, number>>): number {
  return Object.values(cargo).reduce((sum, value) => sum + value, 0);
}

describe("village community experiment", () => {
  it("runs authored layout with matched windows, same cohort and explicit local-store setup", () => {
    const result = runVillageCommunityExperiment({
      seed: 42,
      layouts: ["cliffside-harbor"],
      durationSeconds: 60,
      midRunSeconds: 30,
      sampleSeconds: 0.5,
    });

    expect(result.kind).toBe("village-community-experiment");
    expect(result.version).toBe(1);
    expect(result.clock.fixedStepSeconds).toBe(0.02);
    expect(result.layouts).toHaveLength(1);

    for (const layoutId of ["cliffside-harbor"] as const) {
      const layout = okLayout(result, layoutId);
      expect(layout.inputs.seed).toBe(42);
      expect(layout.inputs.cohort).toHaveLength(8);
      expect(new Set(layout.inputs.cohort.map((entry) => entry.homeNodeId)).size).toBeGreaterThan(1);
      expect(layout.comparison.early.window).toMatchObject({
        name: "early",
        startSeconds: 0,
        endSeconds: 30,
      });
      expect(layout.comparison.late.window).toMatchObject({
        name: "late",
        startSeconds: 30,
        endSeconds: 60,
      });

      const control = layout.branches.control;
      const treatment = layout.branches.treatment;
      expect(control.arm).toBe("central-store");
      expect(treatment.arm).toBe("two-local-stores");

      // Central uses the authored store; treatment has exactly two local
      // stores, no authored central store, and records its public-equivalent
      // setup edits and mid-run damage.
      expect(control.setup.stores).toHaveLength(1);
      expect(control.setup.stores[0]?.provenance).toBe("authored");
      expect(control.setup.setupEdits).toHaveLength(0);
      expect(treatment.setup.stores).toHaveLength(2);
      expect(
        treatment.setup.stores.some(
          (store) => store.siteId === control.setup.stores[0]?.siteId
        )
      ).toBe(false);
      expect(treatment.setup.stores.every((store) => store.provenance !== "authored")).toBe(
        true
      );
      expect(treatment.setup.setupEdits.some((edit) => edit.type === "erase")).toBe(true);
      expect(
        treatment.setup.setupEdits.some(
          (edit) => edit.placementKind === "store" && edit.placementId
        )
      ).toBe(true);
      expect(
        treatment.setup.setupEdits.some(
          (edit) => edit.type === "placeStructure" && edit.accepted
        )
      ).toBe(true);
      expect(
        layout.inputs.commands.filter(
          (command) => command.branch === "treatment"
        ).length
      ).toBe(treatment.setup.setupEdits.length);
      expect(
        layout.inputs.commands.some(
          (command) =>
            command.branch === "both" &&
            command.kind === "mid-run:damageBridge" &&
            command.atSeconds === 30
        )
      ).toBe(true);
      expect(
        treatment.setup.stores.every(
          (store) => store.provenance === "typed-placement"
        )
      ).toBe(true);

      // Same initial stock total across branches (2 food + 2 materials).
      const controlStock = control.setup.initialStores.reduce<Record<string, number>>(
        (total, entry) => {
          for (const [item, amount] of Object.entries(entry.cargo)) {
            total[item] = (total[item] ?? 0) + amount;
          }
          return total;
        },
        {}
      );
      const treatmentStock = treatment.setup.initialStores.reduce<Record<string, number>>(
        (total, entry) => {
          for (const [item, amount] of Object.entries(entry.cargo)) {
            total[item] = (total[item] ?? 0) + amount;
          }
          return total;
        },
        {}
      );
      expect(controlStock).toEqual({ food: 2, materials: 2 });
      expect(treatmentStock).toEqual(controlStock);
      expect(treatment.setup.initialStores.every((entry) => cargoTotal(entry.cargo) === 2)).toBe(true);

      // Branches and windows share the same clock boundaries and mid-run edit.
      for (const branch of [control, treatment]) {
        expect(branch.setup.midRunEdit.accepted).toBe(true);
        expect(branch.setup.midRunEdit.atSeconds).toBe(30);
        expect(branch.setup.midRunEdit.revision).toBeGreaterThan(
          branch.setup.midRunEdit.baseRevision
        );
        expect(branch.windows.early.window).toMatchObject({
          startSeconds: 0,
          endSeconds: 30,
        });
        expect(branch.windows.late.window).toMatchObject({
          startSeconds: 30,
          endSeconds: 60,
        });
        for (const window of [branch.windows.early, branch.windows.late, branch.total]) {
          expect(window.residentTime.walking.value).not.toBeNull();
          expect(window.residentTime.waiting.value).not.toBeNull();
          expect(window.residentTime.walking.value!).toBeGreaterThanOrEqual(0);
          expect(window.residentTime.waiting.value!).toBeGreaterThanOrEqual(0);
          expect(window.residentTime.helperWalking.value).not.toBeNull();
          expect(window.residentTime.helperWaiting.value).not.toBeNull();
          expect(window.handoffs.offered.value).not.toBeNull();
          expect(window.handoffs.completed.value).not.toBeNull();
          expect(window.handoffs.partnerChanges.value).not.toBeNull();
          expect(window.work.completed.value).not.toBeNull();
          expect(window.delivery.cargoDelivered.value).not.toBeNull();
          // Shares never smuggle missing evidence as zero.
          for (const site of window.handoffs.offersBySite.sites) {
            if (window.handoffs.offersBySite.total.value === 0) {
              expect(site.share.value).toBeNull();
            } else {
              expect(site.share.value).not.toBeNull();
            }
          }
        }
        expect(control.setup.midRunEdit.bridgeId).toBe(
          treatment.setup.midRunEdit.bridgeId
        );
        expect(control.setup.midRunEdit.cell).toEqual(
          treatment.setup.midRunEdit.cell
        );
      }

      // Separate comparison families; no composite score field is introduced.
      expect(layout.comparison.early.residentTime.walking).toHaveProperty("treatment");
      expect(layout.comparison.early.residentTime.walking).toHaveProperty("control");
      expect(layout.comparison.early.handoffs.offered).toHaveProperty("treatment");
      expect(layout.comparison.early.work.completed).toHaveProperty("value");
      expect(
        (result as unknown as Record<string, unknown>).score
      ).toBeUndefined();
      expect(JSON.stringify(result)).not.toMatch(/"compositeScore"/);
    }

    const text = formatVillageCommunityReport(result);
    expect(text).toContain("[cliffside-harbor]");
    expect(text).toContain("Separate families only");
    expect(text).toContain("HUD-hidden playtest recipe");
    expect(text).not.toContain("unavailables");
  });

  it("is deterministic for the same seed/layout/inputs and reports first store delivery timing", () => {
    const options = {
      seed: 42,
      layouts: ["cliffside-harbor"] as const,
      durationSeconds: 30,
      midRunSeconds: 15,
    };
    const first = runVillageCommunityExperiment(options);
    const second = runVillageCommunityExperiment(options);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    const layout = okLayout(first, "cliffside-harbor");
    const treatment = layout.branches.treatment;
    expect(treatment.response.firstStoreDelivery).toHaveLength(2);
    expect(
      treatment.response.firstStoreDelivery.some(
        (entry) => entry.delaySeconds.value !== null
      )
    ).toBe(true);
  });

  it("distinguishes absent evidence (null + reason) from observed zero", () => {
    const result = runVillageCommunityExperiment({
      seed: 42,
      layouts: ["cliffside-harbor"],
      durationSeconds: 0.2,
      midRunSeconds: 0.1,
    });
    const layout = okLayout(result, "cliffside-harbor");
    const early = layout.branches.control.windows.early;
    expect(early.handoffs.offered.value).toBe(0);
    expect(early.handoffs.offersBySite.total.value).toBe(0);
    expect(early.handoffs.offersBySite.topSiteShare.value).toBeNull();
    expect(early.handoffs.offersBySite.topSiteShare.unavailableReason).toBe(
      "no_handoff_offers_observed"
    );
    const storeDelivery = layout.branches.control.response.firstStoreDelivery[0];
    expect(storeDelivery?.delaySeconds.value).toBeNull();
    expect(storeDelivery?.delaySeconds.unavailableReason).toBe(
      "no_delivery_observed_for_store_in_run"
    );
  });

  it("reports the smaller-fixture handoff cost evidence without changing policy", () => {
    const audit = runVillageCommunitySmallerFixtureAudit();
    expect(audit.plannedCosts).toMatchObject({
      soloResumeSeconds: 1,
      sharedResumeSeconds: 0.3,
      handoffPlanChosen: true,
    });
    expect(audit.finding.exposed).toBe(true);
    expect(audit.finding.policyChanged).toBe(false);
    expect(audit.solo.walkingPlusWaitingSeconds.value).toBe(1);
    expect(audit.shared.walkingPlusWaitingSeconds.value).toBe(1.66);
    expect(audit.shared.helperWalkingSeconds.value).toBeGreaterThan(0);
    expect(audit.shared.helperWaitingSeconds.value).toBeGreaterThan(0);
    expect(audit.difference.walkingPlusWaitingSeconds.value).toBe(0.66);
    expect(audit.shared.handoffsOffered.value).toBe(1);
    expect(audit.shared.handoffsCompleted.value).toBe(1);
  });
});
