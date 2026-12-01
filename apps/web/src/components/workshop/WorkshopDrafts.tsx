import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import {
  createShipSceneFromBlueprint,
  createTrialStarterParts,
  PROVING_TRIALS,
  type Part,
  type ProvingTrialId,
  type ShipBlueprintId,
  type TrialEnvironment,
} from "@blocks/core";

function useWorkshopDraftState() {
  const trial = useState<ProvingTrialId>("battle_bots");
  const trialBuilds = useState(() =>
    Object.fromEntries(
      PROVING_TRIALS.map(({ id }) => [id, createTrialStarterParts(id)])
    ) as Record<ProvingTrialId, Record<string, Part>>
  );
  const trialEnvironments = useState(() =>
    Object.fromEntries(
      PROVING_TRIALS.map(({ id, environment }) => [id, { ...environment }])
    ) as Record<ProvingTrialId, TrialEnvironment>
  );
  const trialHistory = useState<Record<string, Part>[]>([]);
  const wonTrials = useState<Record<string, boolean>>({});
  const shipParts = useState(() => createShipSceneFromBlueprint("dart").parts);
  const shipBlueprint = useState<ShipBlueprintId | null>("dart");
  const shipHistory = useState<Record<string, Part>[]>([]);
  const nextShipPartId = useRef(100);

  return {
    trial, trialBuilds, trialEnvironments, trialHistory, wonTrials,
    shipParts, shipBlueprint, shipHistory, nextShipPartId,
  };
}

const WorkshopDrafts = createContext<ReturnType<typeof useWorkshopDraftState> | null>(null);

export function WorkshopDraftProvider({ children }: { children: ReactNode }) {
  const drafts = useWorkshopDraftState();
  return <WorkshopDrafts.Provider value={drafts}>{children}</WorkshopDrafts.Provider>;
}

export function useWorkshopDrafts() {
  const drafts = useContext(WorkshopDrafts);
  if (!drafts) throw new Error("Workshop draft provider is missing");
  return drafts;
}
