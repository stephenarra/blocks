/**
 * Pure village micro-reaction policy.
 *
 * Reactions are short, presentation-facing beats attached to a resident. This
 * module only proposes and ages them; it never mutates simulation state,
 * pauses the clock, advances travel or moves cargo.
 */

import {
  DEFAULT_VILLAGE_PACING_CONFIG,
  type VillageDrives,
  type VillageReactionKind,
  type VillageReactionState,
} from "./types";

export interface VillageReactionTrigger {
  readonly kind:
    | "graph_replaced"
    | "memory_shared"
    | "project_completed"
    | "drive_tick";
  readonly residentId: string;
  readonly nodeId: string;
  readonly targetNodeId: string | null;
  readonly counterpartyId: string | null;
  readonly causeEventId: string | null;
  readonly drives: VillageDrives;
  readonly idle: boolean;
}

const SHIVER_WARMTH_THRESHOLD = 0.7;
const REST_ENERGY_THRESHOLD = 0.7;

function validResidentId(residentId: string): boolean {
  return typeof residentId === "string" && residentId.trim().length > 0;
}

function resolveDuration(durationSeconds: number | undefined): number {
  if (
    typeof durationSeconds === "number" &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
  ) {
    return durationSeconds;
  }
  return DEFAULT_VILLAGE_PACING_CONFIG.reactionDurationSeconds;
}

function buildReaction(
  trigger: VillageReactionTrigger,
  kind: VillageReactionKind,
  durationSeconds: number
): VillageReactionState {
  return {
    kind,
    targetNodeId: trigger.targetNodeId,
    counterpartyId: trigger.counterpartyId,
    remainingSeconds: durationSeconds,
    causeEventId: trigger.causeEventId,
  };
}

/**
 * Proposes one reaction beat for a resident from a typed trigger. Returns
 * `null` when the trigger is not eligible or the resident identity is empty.
 */
export function proposeVillageReaction(
  trigger: VillageReactionTrigger,
  durationSeconds?: number
): VillageReactionState | null {
  if (!validResidentId(trigger.residentId)) return null;

  let kind: VillageReactionKind;
  switch (trigger.kind) {
    case "graph_replaced":
      // Idle or traveling residents notice an edited place; the kernel only
      // emits this trigger for those eligible residents.
      kind = "notice_edit";
      break;
    case "memory_shared":
      kind = "chat_share";
      break;
    case "project_completed":
      kind = "celebrate";
      break;
    case "drive_tick":
      if (trigger.drives.warmth >= SHIVER_WARMTH_THRESHOLD) {
        kind = "shiver";
      } else if (
        trigger.idle &&
        trigger.drives.energy >= REST_ENERGY_THRESHOLD
      ) {
        kind = "stretch_rest";
      } else {
        return null;
      }
      break;
    default:
      return null;
  }

  return buildReaction(trigger, kind, resolveDuration(durationSeconds));
}

/**
 * Advances an active reaction by `dt` simulated seconds. Returns `null` once
 * the beat expires, never mutating the input reaction and never going negative.
 */
export function tickVillageReaction(
  reaction: VillageReactionState | null | undefined,
  dt: number
): VillageReactionState | null {
  if (reaction === null || reaction === undefined) return null;
  const remainingSeconds = reaction.remainingSeconds - dt;
  if (!(remainingSeconds > 0)) return null;
  return { ...reaction, remainingSeconds };
}

/**
 * Whether an active reaction briefly pauses the resident's task. Readable
 * notices and chats interrupt; overlays (shiver, stretch, celebrate) do not.
 */
export function villageReactionInterruptsTask(
  reaction: VillageReactionState | null | undefined
): boolean {
  if (reaction === null || reaction === undefined) return false;
  return reaction.kind === "notice_edit" || reaction.kind === "chat_share";
}
