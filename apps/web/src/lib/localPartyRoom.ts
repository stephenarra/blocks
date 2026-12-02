import {
  applyCommand,
  CONTRAPTION_ARENA_MODE_ID,
  createScrapyardStarterParts,
  createShipSceneFromBlueprint,
  getPartDefinition,
  PARTY_HUB_MODE_ID,
  SCRAPYARD_RUMBLE_MODE_ID,
  getArenaSpawnSlot,
  getGameEngine,
  getGameMode,
  validateWorldCommandForSession,
  prepareArenaWorldCommand,
  type Assembly,
  type Command,
  type FrankensteinHighlight,
  type Part,
  type PlayerRole,
  type RoomState,
  type RoundResult,
  type SceneState,
} from "@blocks/core";

export const LOCAL_PARTY_PLAYER_ID = "local_1";

export interface LocalPartySession {
  room: RoomState;
  scene: SceneState;
}

const cloneScene = (scene: SceneState): SceneState => ({
  ...scene,
  parts: { ...scene.parts },
  assemblies: { ...scene.assemblies },
  layers: { ...scene.layers },
  layerOrder: [...scene.layerOrder],
});

const cloneRoom = (room: RoomState): RoomState => ({
  ...room,
  players: Object.fromEntries(
    Object.entries(room.players).map(([k, v]) => [k, { ...v }])
  ),
  eliminatedIds: [...room.eliminatedIds],
  lastResult: room.lastResult ? { ...room.lastResult } : null,
});

export const createLocalPartySession = (
  code: string,
  initialModeId?: string
): LocalPartySession => {
  const mode = getGameMode(initialModeId ?? PARTY_HUB_MODE_ID);
  const isContraptionMode = mode.roles.includes("player");
  return {
    scene: mode.createInitialScene(),
    room: {
      code,
      modeId: mode.id,
      phase: "lobby",
      phaseEndsAt: null,
      roundNumber: 0,
      hostId: LOCAL_PARTY_PLAYER_ID,
      players: {
        [LOCAL_PARTY_PLAYER_ID]: {
          id: LOCAL_PARTY_PLAYER_ID,
          name: "Player 1",
          color: "#38BDF8",
          role: isContraptionMode ? "player" : "architect",
          ready: false,
          score: 0,
          connected: true,
        },
      },
      buildBudgetRemaining: mode.buildBudget,
      buildBudgetMax: mode.buildBudget,
      eliminatedIds: [],
      lastResult: null,
    },
  };
};

export const localSetRole = (
  session: LocalPartySession,
  role: PlayerRole
): LocalPartySession => {
  const room = cloneRoom(session.room);
  const self = room.players[LOCAL_PARTY_PLAYER_ID];
  if (self) {
    self.role = role;
  }
  return { room, scene: session.scene };
};

export const localSwapRoles = (
  session: LocalPartySession
): LocalPartySession => {
  const room = cloneRoom(session.room);
  for (const p of Object.values(room.players)) {
    if (p.role === "architect") p.role = "runner";
    else if (p.role === "runner") p.role = "architect";
  }
  return { room, scene: session.scene };
};

export const localSetMode = (
  session: LocalPartySession,
  modeId: string
): LocalPartySession => {
  const mode = getGameMode(modeId);
  const isContraptionMode = mode.roles.includes("player");
  const room = cloneRoom(session.room);
  room.modeId = mode.id;
  room.phase = "lobby";
  room.phaseEndsAt = null;
  room.lastResult = null;
  room.eliminatedIds = [];
  room.buildBudgetRemaining = mode.buildBudget;
  room.buildBudgetMax = mode.buildBudget;
  const self = room.players[LOCAL_PARTY_PLAYER_ID];
  if (self) {
    self.ready = false;
    self.role = isContraptionMode ? "player" : "architect";
  }
  return { room, scene: mode.createInitialScene() };
};

export const localStartRound = (
  session: LocalPartySession,
  nowMs: number = Date.now()
): LocalPartySession => {
  const mode = getGameMode(session.room.modeId);
  if (getGameEngine(mode) !== "voxel") return session;
  const room = cloneRoom(session.room);
  room.roundNumber += 1;
  room.lastResult = null;
  room.eliminatedIds = [];
  room.buildBudgetRemaining = mode.buildBudget;
  room.buildBudgetMax = mode.buildBudget;
  const self = room.players[LOCAL_PARTY_PLAYER_ID];
  if (self) self.ready = false;

  if ((mode.buildDurationSec ?? 0) > 0) {
    room.phase = "building";
    room.phaseEndsAt = nowMs + (mode.buildDurationSec ?? 60) * 1000;
  } else if (mode.countdownSec > 0) {
    room.phase = "countdown";
    room.phaseEndsAt = nowMs + mode.countdownSec * 1000;
  } else {
    room.phase = "playing";
    room.phaseEndsAt = nowMs + mode.roundDurationSec * 1000;
  }

  return { room, scene: mode.createInitialScene() };
};

export const localResetRound = (
  session: LocalPartySession
): LocalPartySession => {
  const mode = getGameMode(session.room.modeId);
  const room = cloneRoom(session.room);
  room.phase = "lobby";
  room.phaseEndsAt = null;
  room.lastResult = null;
  room.eliminatedIds = [];
  room.buildBudgetRemaining = mode.buildBudget;
  room.buildBudgetMax = mode.buildBudget;
  return { room, scene: mode.createInitialScene() };
};

export const localApplyWorldCommand = (
  session: LocalPartySession,
  command: Command
): { session: LocalPartySession; error: string | null } => {
  const self = session.room.players[LOCAL_PARTY_PLAYER_ID];
  const role: PlayerRole = self?.role ?? "architect";
  const check = validateWorldCommandForSession(
    role,
    session.room.phase,
    command,
    session.room.buildBudgetRemaining
  );
  if (!check.allowed) {
    return { session, error: check.reason ?? "Command not allowed" };
  }
  const scene = cloneScene(session.scene);
  const prepared = prepareArenaWorldCommand(session.room.modeId, scene, command);
  if (!prepared) return { session, error: "That action is unavailable here." };
  const res = applyCommand(scene, prepared);
  if (!res.changed) {
    return { session, error: null };
  }
  const room = cloneRoom(session.room);
  if (room.phase === "playing" && check.cost > 0) {
    room.buildBudgetRemaining = Math.max(
      0,
      room.buildBudgetRemaining - check.cost
    );
  }
  return { session: { room, scene }, error: null };
};

export const localSubmitAssembly = (
  session: LocalPartySession,
  name: string,
  parts: Record<string, Part>,
  nowMs: number = Date.now()
): LocalPartySession => {
  const mode = getGameMode(session.room.modeId);
  const room = cloneRoom(session.room);
  const scene = cloneScene(session.scene);
  const slot = getArenaSpawnSlot(0, 1);
  const halfYaw = slot.yaw / 2;
  const assembly: Assembly = {
    id: LOCAL_PARTY_PLAYER_ID,
    name: name.trim().slice(0, 32) || "My Craft",
    parts:
      Object.keys(parts).length > 0
        ? parts
        : mode.id === SCRAPYARD_RUMBLE_MODE_ID
          ? createScrapyardStarterParts()
          : createShipSceneFromBlueprint("dart").parts,
    transform: {
      position: slot.position,
      quaternion: [0, Math.sin(halfYaw), 0, Math.cos(halfYaw)],
      scale: 1,
    },
    physicsMode: "dynamic",
    ownerId: LOCAL_PARTY_PLAYER_ID,
    tags: ["contraption"],
  };
  applyCommand(scene, { type: "add_assembly", assembly });
  const self = room.players[LOCAL_PARTY_PLAYER_ID];
  if (self) self.ready = true;

  if (mode.countdownSec > 0) {
    room.phase = "countdown";
    room.phaseEndsAt = nowMs + mode.countdownSec * 1000;
  } else {
    room.phase = "playing";
    room.phaseEndsAt = nowMs + mode.roundDurationSec * 1000;
  }
  return { room, scene };
};

const computeLocalFrankenstein = (
  session: LocalPartySession,
  salvagedCount = 0
): FrankensteinHighlight | undefined => {
  if (session.room.modeId !== SCRAPYARD_RUMBLE_MODE_ID) return undefined;
  const self = session.room.players[LOCAL_PARTY_PLAYER_ID];
  const assembly = session.scene.assemblies[LOCAL_PARTY_PLAYER_ID];
  if (!self || !assembly) return undefined;
  let totalMass = 0;
  for (const part of Object.values(assembly.parts)) {
    totalMass += getPartDefinition(part.kind).physics.mass;
  }
  return {
    playerId: self.id,
    playerName: self.name,
    partCount: Object.keys(assembly.parts).length,
    salvagedCount,
    totalMass: Math.round(totalMass * 100) / 100,
  };
};

const finishLocalRound = (
  session: LocalPartySession,
  winnerRole: PlayerRole | null,
  winnerPlayerId: string | null,
  reason: string,
  salvagedCount = 0
): LocalPartySession => {
  const room = cloneRoom(session.room);
  if (room.phase === "round_end") return session;
  room.phase = "round_end";
  room.phaseEndsAt = null;
  const self = room.players[LOCAL_PARTY_PLAYER_ID];
  if (self && (winnerPlayerId === self.id || winnerRole === self.role)) {
    self.score += 1;
  }
  const frankensteinHighlight = computeLocalFrankenstein(session, salvagedCount);
  const result: RoundResult = {
    winnerRole,
    winnerPlayerId,
    reason,
    scores: self ? { [self.id]: self.score } : {},
    ...(frankensteinHighlight ? { frankensteinHighlight } : {}),
  };
  room.lastResult = result;
  return { room, scene: session.scene };
};

export const localAttachSalvagePart = (
  session: LocalPartySession,
  partId: string,
  part: Part
): LocalPartySession => {
  const scene = cloneScene(session.scene);
  const existing = scene.assemblies[LOCAL_PARTY_PLAYER_ID];
  if (!existing) return session;
  scene.assemblies[LOCAL_PARTY_PLAYER_ID] = {
    ...existing,
    parts: {
      ...existing.parts,
      [partId]: part,
    },
  };
  return { room: session.room, scene };
};

export const localTriggerEvent = (
  session: LocalPartySession,
  event: "goal_reached" | "player_fell" | "eliminated",
  salvagedCount = 0
): LocalPartySession => {
  if (session.room.phase !== "playing") return session;
  const mode = getGameMode(session.room.modeId);
  const self = session.room.players[LOCAL_PARTY_PLAYER_ID];
  if (event === "goal_reached" && self?.role === "runner") {
    return finishLocalRound(
      session,
      "runner",
      self.id,
      mode.cooperative
        ? `${self.name} reached the Goal with the guide!`
        : `${self.name} reached the Goal Beacon!`
    );
  }
  if (
    event === "eliminated" &&
    (mode.id === CONTRAPTION_ARENA_MODE_ID ||
      mode.id === SCRAPYARD_RUMBLE_MODE_ID)
  ) {
    const room = cloneRoom(session.room);
    if (!room.eliminatedIds.includes(LOCAL_PARTY_PLAYER_ID)) {
      room.eliminatedIds.push(LOCAL_PARTY_PLAYER_ID);
    }
    return finishLocalRound(
      { room, scene: session.scene },
      null,
      null,
      `${self?.name ?? "Player 1"} was knocked out of the arena!`,
      salvagedCount
    );
  }
  return session;
};

export const localTickTimers = (
  session: LocalPartySession,
  nowMs: number = Date.now(),
  salvagedCount = 0
): LocalPartySession => {
  const { phase, phaseEndsAt } = session.room;
  if (phaseEndsAt === null || nowMs < phaseEndsAt) return session;
  const mode = getGameMode(session.room.modeId);

  if (phase === "building") {
    return localSubmitAssembly(
      session,
      "My Craft",
      mode.id === SCRAPYARD_RUMBLE_MODE_ID
        ? createScrapyardStarterParts()
        : createShipSceneFromBlueprint("dart").parts,
      nowMs
    );
  }

  if (phase === "countdown") {
    const room = cloneRoom(session.room);
    room.phase = "playing";
    room.phaseEndsAt = nowMs + mode.roundDurationSec * 1000;
    return { room, scene: session.scene };
  }

  if (phase === "playing") {
    if (
      mode.id === CONTRAPTION_ARENA_MODE_ID ||
      mode.id === SCRAPYARD_RUMBLE_MODE_ID
    ) {
      return finishLocalRound(
        session,
        "player",
        LOCAL_PARTY_PLAYER_ID,
        mode.id === SCRAPYARD_RUMBLE_MODE_ID
          ? "Time up! You survived Scrapyard Rumble!"
          : "Time up! You survived the Contraption Arena!",
        salvagedCount
      );
    }
    return finishLocalRound(
      session,
      mode.cooperative ? null : "architect",
      null,
      mode.cooperative
        ? "Time expired before crossing the chasm!"
        : "Time expired! The Architect held the course!"
    );
  }

  return session;
};
