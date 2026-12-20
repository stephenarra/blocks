import { useCallback, useEffect, useRef, useState } from "react";
import {
  createInitialDefenseState,
  DEFENSE_START_ENERGY,
  DEFENSE_TICK_DT,
  placeDefenseTower,
  sellDefenseTower,
  sendNextDefenseWaveNow,
  startDefenseMatch,
  stepDefenseState,
  upgradeDefenseTower,
  type DefenseClientMessage,
  type DefenseMatchState,
  type DefenseServerMessage,
  type DefenseTowerKind,
} from "@blocks/core";
import { env } from "@/env.mjs";

export type DefenseConnectionMode = "connecting" | "authoritative" | "local";

const wsBaseUrl = env.NEXT_PUBLIC_WS_SERVER || "ws://localhost:4444";

export interface UseDefenseSessionResult {
  state: DefenseMatchState;
  playerId: string;
  connectionMode: DefenseConnectionMode;
  lastError: string | null;
  startMatch: () => void;
  placeTower: (kind: DefenseTowerKind, x: number, z: number) => void;
  upgradeTower: (towerId: string) => void;
  sellTower: (towerId: string) => void;
  sendWaveNow: () => void;
}

const cloneState = (s: DefenseMatchState): DefenseMatchState => ({
  ...s,
  spawnQueue: [...s.spawnQueue],
  players: Object.fromEntries(
    Object.entries(s.players).map(([k, v]) => [k, { ...v }])
  ),
  towers: Object.fromEntries(
    Object.entries(s.towers).map(([k, v]) => [k, { ...v }])
  ),
  enemies: s.enemies.map((e) => ({ ...e })),
  projectiles: s.projectiles.map((p) => ({ ...p })),
  beams: s.beams.map((b) => ({ ...b })),
});

/**
 * Connects to the authoritative Cloudflare Durable Object (`/defense/<code>`).
 * Falls back cleanly to a local deterministic @blocks/core loop if the WS server
 * is unavailable (e.g., offline solo dev), using the exact same simulation code.
 */
export const useDefenseSession = (
  code: string,
  playerName: string,
  offline = false
): UseDefenseSessionResult => {
  const [state, setState] = useState<DefenseMatchState>(() =>
    createInitialDefenseState(code)
  );
  const [playerId, setPlayerId] = useState<string>("local_1");
  const [connectionMode, setConnectionMode] =
    useState<DefenseConnectionMode>("connecting");
  const [lastError, setLastError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const modeRef = useRef<DefenseConnectionMode>("connecting");
  const localStateRef = useRef<DefenseMatchState>(createInitialDefenseState(code));
  const localTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startLocalFallback = useCallback(() => {
    if (modeRef.current === "local") return;
    modeRef.current = "local";
    setConnectionMode("local");
    setPlayerId("local_1");

    const init = createInitialDefenseState(code);
    init.players.local_1 = {
      id: "local_1",
      name: playerName || "Defender 1",
      color: "#38BDF8",
      energy: DEFENSE_START_ENERGY,
      kills: 0,
      connected: true,
    };
    localStateRef.current = init;
    setState(cloneState(init));

    if (localTimerRef.current) clearInterval(localTimerRef.current);
    localTimerRef.current = setInterval(() => {
      if (localStateRef.current.phase !== "playing") return;
      stepDefenseState(localStateRef.current, DEFENSE_TICK_DT);
      setState(cloneState(localStateRef.current));
    }, Math.round(DEFENSE_TICK_DT * 1000));
  }, [code, playerName]);

  useEffect(() => {
    let closed = false;

    if (offline) {
      modeRef.current = "connecting";
      startLocalFallback();
      return () => {
        closed = true;
        if (localTimerRef.current) {
          clearInterval(localTimerRef.current);
          localTimerRef.current = null;
        }
      };
    }

    modeRef.current = "connecting";
    setConnectionMode("connecting");

    const trimmedBase = wsBaseUrl.replace(/\/+$/, "");
    const url = `${trimmedBase}/defense/${encodeURIComponent(code)}`;

    let ws: WebSocket | null = null;
    const fallbackTimeout = setTimeout(() => {
      if (!closed && modeRef.current === "connecting") {
        ws?.close();
        startLocalFallback();
      }
    }, 2500);

    try {
      ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed) return;
        clearTimeout(fallbackTimeout);
        modeRef.current = "authoritative";
        setConnectionMode("authoritative");
        const joinMsg: DefenseClientMessage = {
          type: "join",
          name: playerName || "Defender",
        };
        ws?.send(JSON.stringify(joinMsg));
      };

      ws.onmessage = (event) => {
        if (closed || typeof event.data !== "string") return;
        try {
          const msg = JSON.parse(event.data) as DefenseServerMessage;
          if (msg.type === "welcome") {
            setPlayerId(msg.playerId);
            setState(msg.state);
            setLastError(null);
          } else if (msg.type === "snapshot") {
            setState(msg.state);
          } else if (msg.type === "error") {
            setLastError(msg.message);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        if (!closed && modeRef.current === "connecting") {
          clearTimeout(fallbackTimeout);
          startLocalFallback();
        }
      };

      ws.onclose = () => {
        if (!closed && modeRef.current === "connecting") {
          clearTimeout(fallbackTimeout);
          startLocalFallback();
        }
      };
    } catch {
      clearTimeout(fallbackTimeout);
      startLocalFallback();
    }

    return () => {
      closed = true;
      clearTimeout(fallbackTimeout);
      if (localTimerRef.current) {
        clearInterval(localTimerRef.current);
        localTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [code, playerName, offline, startLocalFallback]);

  const sendAction = useCallback((msg: DefenseClientMessage) => {
    setLastError(null);
    if (
      modeRef.current === "authoritative" &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify(msg));
      return;
    }

    if (modeRef.current === "local") {
      const s = localStateRef.current;
      switch (msg.type) {
        case "start_match":
          startDefenseMatch(s);
          break;
        case "place_tower":
          if (!placeDefenseTower(s, "local_1", msg.kind, msg.x, msg.z)) {
            setLastError("Cannot place tower there or insufficient energy");
          }
          break;
        case "upgrade_tower":
          if (!upgradeDefenseTower(s, "local_1", msg.towerId)) {
            setLastError("Not enough energy or max level reached");
          }
          break;
        case "sell_tower":
          sellDefenseTower(s, "local_1", msg.towerId);
          break;
        case "send_wave":
          sendNextDefenseWaveNow(s, "local_1");
          break;
        case "join":
          break;
      }
      setState(cloneState(s));
    }
  }, []);

  return {
    state,
    playerId,
    connectionMode,
    lastError,
    startMatch: useCallback(() => sendAction({ type: "start_match" }), [sendAction]),
    placeTower: useCallback(
      (kind, x, z) => sendAction({ type: "place_tower", kind, x, z }),
      [sendAction]
    ),
    upgradeTower: useCallback(
      (towerId) => sendAction({ type: "upgrade_tower", towerId }),
      [sendAction]
    ),
    sellTower: useCallback(
      (towerId) => sendAction({ type: "sell_tower", towerId }),
      [sendAction]
    ),
    sendWaveNow: useCallback(() => sendAction({ type: "send_wave" }), [sendAction]),
  };
};
