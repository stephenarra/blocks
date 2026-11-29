import type { SimRuntimeSnapshot } from "./types";

/**
 * Minimal subset of y-protocols Awareness needed for multiplayer physics sync.
 * Keeping this structurally typed makes it trivial to unit test without a live WebSocket.
 */
export interface SimAwarenessLike {
  readonly clientID: number;
  getStates: () => Map<number, Record<string, unknown>>;
  setLocalStateField: (field: string, value: unknown) => void;
  on: (event: "change", cb: () => void) => void;
  off: (event: "change", cb: () => void) => void;
}

export interface SimAwarenessState {
  hostId: number;
  seq: number;
  snapshot: SimRuntimeSnapshot;
}

export type SimRemoteAction =
  | {
      id: number;
      type: "activate_control";
      bodyId: string;
    }
  | {
      id: number;
      type: "reset";
    }
  | {
      id: number;
      type: "set_test_running";
      running: boolean;
    };

export const SIM_STATE_FIELD = "simState";
export const SIM_ACTION_FIELD = "simAction";

/**
 * Deterministic host election: the connected peer with the lowest numeric clientID
 * is the authoritative Physics Host. If they disconnect, Awareness removes them
 * and the next lowest clientID immediately takes over with zero configuration.
 */
export const electPhysicsHost = (awareness: SimAwarenessLike): number => {
  const states = awareness.getStates();
  let minId = awareness.clientID;
  for (const clientId of states.keys()) {
    if (typeof clientId === "number" && clientId < minId) {
      minId = clientId;
    }
  }
  return minId;
};

export const isLocalPhysicsHost = (awareness: SimAwarenessLike): boolean =>
  electPhysicsHost(awareness) === awareness.clientID;

/**
 * Reads the latest physics snapshot published by the currently elected host.
 */
export const readHostSimSnapshot = (
  awareness: SimAwarenessLike
): SimAwarenessState | null => {
  const hostId = electPhysicsHost(awareness);
  const hostState = awareness.getStates().get(hostId);
  const raw = hostState?.[SIM_STATE_FIELD];
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<SimAwarenessState>;
  if (
    typeof candidate.seq !== "number" ||
    !candidate.snapshot ||
    typeof candidate.snapshot !== "object"
  ) {
    return null;
  }
  return candidate as SimAwarenessState;
};

/**
 * Publishes an ephemeral physics interaction (flip switch, poke, reset, start/stop test)
 * so the elected Physics Host applies it for everyone in the room.
 */
let nextActionSeq = 1;
export const sendRemoteSimAction = (
  awareness: SimAwarenessLike,
  action:
    | { type: "activate_control"; bodyId: string }
    | { type: "reset" }
    | { type: "set_test_running"; running: boolean }
): SimRemoteAction => {
  const payload: SimRemoteAction = {
    ...action,
    id: Date.now() * 1000 + (nextActionSeq++ % 1000),
  };
  awareness.setLocalStateField(SIM_ACTION_FIELD, payload);
  return payload;
};

/**
 * Collects any newly published remote actions from peers (deduplicated by clientID + action.id).
 */
export const collectNewRemoteActions = (
  awareness: SimAwarenessLike,
  lastSeenByClient: Map<number, number>
): SimRemoteAction[] => {
  const fresh: SimRemoteAction[] = [];
  for (const [clientId, state] of awareness.getStates().entries()) {
    if (clientId === awareness.clientID) continue;
    const raw = state?.[SIM_ACTION_FIELD];
    if (!raw || typeof raw !== "object") continue;
    const action = raw as Partial<SimRemoteAction>;
    if (typeof action.id !== "number" || typeof action.type !== "string") {
      continue;
    }
    const lastId = lastSeenByClient.get(clientId) ?? 0;
    if (action.id > lastId) {
      lastSeenByClient.set(clientId, action.id);
      fresh.push(action as SimRemoteAction);
    }
  }
  return fresh;
};
