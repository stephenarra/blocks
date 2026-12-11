import {
  createRoomEngineState,
  createScrapyardStarterParts,
  createShipSceneFromBlueprint,
  roomAddPlayer,
  roomApplyWorldCommand,
  roomAttachSalvage,
  roomResetRound,
  roomSetMode,
  roomSetRole,
  roomStartRound,
  roomSubmitAssembly,
  roomSwapRoles,
  roomTickTimers,
  roomTriggerEvent,
  SCRAPYARD_RUMBLE_MODE_ID,
  type Command,
  type Part,
  type PlayerRole,
  type RoomEngineState,
  type RoomTriggerEventType,
} from "@blocks/core";

export const LOCAL_PARTY_PLAYER_ID = "local_1";

export type LocalPartySession = RoomEngineState;

const withSyncedSalvageCount = (
  session: LocalPartySession,
  salvagedCount?: number
): LocalPartySession => {
  if (
    salvagedCount === undefined ||
    salvagedCount <= (session.salvagedCountByPlayer[LOCAL_PARTY_PLAYER_ID] ?? 0)
  ) {
    return session;
  }
  return {
    ...session,
    salvagedCountByPlayer: {
      ...session.salvagedCountByPlayer,
      [LOCAL_PARTY_PLAYER_ID]: salvagedCount,
    },
  };
};

export const createLocalPartySession = (
  code: string,
  initialModeId?: string
): LocalPartySession => {
  const base = createRoomEngineState(code, initialModeId);
  return roomAddPlayer(base, {
    id: LOCAL_PARTY_PLAYER_ID,
    name: "Player 1",
    color: "#38BDF8",
  }).state;
};

export const localSetRole = (
  session: LocalPartySession,
  role: PlayerRole
): LocalPartySession =>
  roomSetRole(session, LOCAL_PARTY_PLAYER_ID, role).state;

export const localSwapRoles = (
  session: LocalPartySession
): LocalPartySession => roomSwapRoles(session).state;

export const localSetMode = (
  session: LocalPartySession,
  modeId: string
): LocalPartySession => roomSetMode(session, modeId).state;

export const localStartRound = (
  session: LocalPartySession,
  nowMs: number = Date.now()
): LocalPartySession => roomStartRound(session, nowMs).state;

export const localResetRound = (
  session: LocalPartySession
): LocalPartySession => roomResetRound(session).state;

export const localApplyWorldCommand = (
  session: LocalPartySession,
  command: Command
): { session: LocalPartySession; error: string | null } => {
  const res = roomApplyWorldCommand(session, LOCAL_PARTY_PLAYER_ID, command);
  const error = res.reply?.type === "error" ? res.reply.message : null;
  return { session: res.state, error };
};

export const localSubmitAssembly = (
  session: LocalPartySession,
  name: string,
  parts: Record<string, Part>,
  nowMs: number = Date.now()
): LocalPartySession => {
  const resolvedParts =
    Object.keys(parts).length > 0
      ? parts
      : session.room.modeId === SCRAPYARD_RUMBLE_MODE_ID
        ? createScrapyardStarterParts()
        : createShipSceneFromBlueprint("dart").parts;
  return roomSubmitAssembly(
    session,
    LOCAL_PARTY_PLAYER_ID,
    name,
    resolvedParts,
    nowMs
  ).state;
};

export const localAttachSalvagePart = (
  session: LocalPartySession,
  partId: string,
  part: Part
): LocalPartySession =>
  roomAttachSalvage(session, LOCAL_PARTY_PLAYER_ID, partId, part).state;

export const localTriggerEvent = (
  session: LocalPartySession,
  event: RoomTriggerEventType,
  salvagedCount?: number
): LocalPartySession =>
  roomTriggerEvent(
    withSyncedSalvageCount(session, salvagedCount),
    LOCAL_PARTY_PLAYER_ID,
    event
  ).state;

export const localTickTimers = (
  session: LocalPartySession,
  nowMs: number = Date.now(),
  salvagedCount?: number
): LocalPartySession => {
  const prepared = withSyncedSalvageCount(session, salvagedCount);
  const res = roomTickTimers(prepared, nowMs);
  return res.changed ? res.state : session;
};
