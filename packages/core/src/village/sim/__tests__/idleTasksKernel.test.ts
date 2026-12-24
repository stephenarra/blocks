import { describe, expect, it } from "vitest";

import {
  assignIdleResidentTask,
  collectLogisticsIdleProposals,
  collectResidentLifeIdleProposals,
} from "../idleTasks";
import { buildEmergentUtilityContext } from "../emergence";
import { pickBestVillageTaskProposal } from "../decisions";
import {
  createRecordingIdleTaskKernel,
  minimalSimState,
  residentIdle,
} from "./villageTestKit";
describe("idle task kernel", () => {
  it("skips assignment when the resident is not idle", () => {
    const kernel = createRecordingIdleTaskKernel();
    const state = minimalSimState({
      residents: [
        residentIdle({
          id: "r1",
          task: { kind: "work", siteId: "garden", workNodeId: "n1", phase: "working", inputStoreId: null, inputCommitmentIds: [], handoffPartnerId: null, handoffStoreId: null, assignedEventId: null, workEventId: null },
        }),
      ],
    });
    assignIdleResidentTask(state, state.residents[0]!, kernel);
    expect(kernel.calls.length).toBe(0);
  });

  it("delivers carried cargo before logistics proposals", () => {
    const store = { siteId: "store", nodeId: "store-node", cargo: { food: 1 } };
    const kernel = createRecordingIdleTaskKernel({
      findBestStore: () => ({ store }),
    });
    const state = minimalSimState({
      residents: [
        residentIdle({
          id: "r1",
          carried: { food: 1 },
        }),
      ],
    });
    assignIdleResidentTask(state, state.residents[0]!, kernel);
    expect(kernel.calls.map((call) => call.method)).toContain("startDeliverTask");
  });

  it("prefers project logistics proposals over idle rest", () => {
    const kernel = createRecordingIdleTaskKernel({
      findProjectCandidate: () => ({
        site: { id: "proj", kind: "bridge", nodeIds: ["n"], rule: { type: "project", workSeconds: 1, inputs: {}, completion: { kind: "open_edge", edgeId: "e1" } } },
        rule: { type: "project", workSeconds: 1, inputs: {}, completion: { kind: "open_edge", edgeId: "e1" } },
        workNodeId: "n",
        inputStore: null,
        inputs: {},
        score: 1,
      }),
    });
    const state = minimalSimState({
      residents: [residentIdle({ id: "r1" })],
    });
    const proposals = collectLogisticsIdleProposals(state, state.residents[0]!, kernel);
    const best = proposals.reduce((left, right) =>
      right.score > left.score ? right : left
    );
    expect(best.reasonCode).toBe("project");
    assignIdleResidentTask(state, state.residents[0]!, kernel);
    expect(kernel.calls.some((call) => call.method === "startWorkTask")).toBe(true);
  });

  it("unified arena prefers logistics project over idle-rest life proposals", () => {
    const kernel = createRecordingIdleTaskKernel({
      findProjectCandidate: () => ({
        site: {
          id: "proj",
          kind: "bridge",
          nodeIds: ["n"],
          rule: {
            type: "project",
            workSeconds: 1,
            inputs: {},
            completion: { kind: "open_edge", edgeId: "e1" },
          },
        },
        rule: {
          type: "project",
          workSeconds: 1,
          inputs: {},
          completion: { kind: "open_edge", edgeId: "e1" },
        },
        workNodeId: "n",
        inputStore: null,
        inputs: {},
        score: 1,
      }),
    });
    const state = minimalSimState({
      config: {
        ...minimalSimState({ residents: [residentIdle({ id: "r1" })] }).config,
        emergence: { utilityAi: true },
      },
      residents: [
        residentIdle({
          id: "r1",
          drives: {
            hunger: 0,
            energy: 0.9,
            warmth: 0.2,
            social: 0.1,
            curiosity: 0.1,
            safety: 0.1,
          },
        }),
      ],
    });
    const logistics = collectLogisticsIdleProposals(
      state,
      state.residents[0]!,
      kernel
    );
    const life = collectResidentLifeIdleProposals(
      buildEmergentUtilityContext(state, state.residents[0]!)
    );
  const merged = [
      ...logistics,
      ...life.map((proposal) => ({
        capabilityId: proposal.capabilityId,
        score: proposal.score,
        reasonCode: proposal.reasonCode,
        proposalId: proposal.proposalId,
      })),
    ];
    const best = pickBestVillageTaskProposal(merged);
    expect(best?.capabilityId).toBe("logistics");
    expect(best?.reasonCode).toBe("project");
  });
});