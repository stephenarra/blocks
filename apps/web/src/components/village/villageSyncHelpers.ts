import * as Y from "yjs";
import {
  createFoundingVillage,
  VILLAGE_GRID_SIZE,
  type VillageCardKind,
  type VillageCommand,
  type VillageDeckState,
  type VillageWorld,
} from "@blocks/core";

export type VillageTool = "path" | "build" | "wall" | "terra" | "erase";
export type VillageTerraBrush = "meadow" | "hill" | "water" | "trees" | "flowers";
export type VillageSimSpeed = 0 | 1 | 2;
export type VillageConnectionStatus = "local" | "connecting" | "local-tabs" | "connected";

export interface VillageDawnBanner {
  cycle: number;
  fortBonus: number;
  coinsEarned?: number;
  unlockedKinds?: readonly VillageCardKind[];
  reachedGoal: boolean;
  at: number;
}

export interface VillagePeerCursor {
  clientId: number;
  name: string;
  color: string;
  gx: number;
  gz: number;
}

export interface VillageAwareness {
  clientID: number;
  setLocalState: (state: Record<string, unknown> | null) => void;
  setLocalStateField: (field: string, value: unknown) => void;
  getStates: () => Map<number, Record<string, unknown>>;
  on: (name: string, fn: () => void) => void;
  off: (name: string, fn: () => void) => void;
}

export interface HistorySession {
  before: VillageWorld | null;
  commands: VillageCommand[];
  via: "local" | "ydoc";
}

export const HISTORY_LIMIT = 40;
export const LOCAL_ORIGIN = "village-local";
export const GAME_ORIGIN = "village-game";
export const SIM_PUBLISH_MS = 50;
export const DIAGNOSTIC_PUBLISH_MS = 250;
export const CURSOR_BROADCAST_MS = 80;
export const CONNECT_FALLBACK_MS = 1200;
export const DUSK_SYNC_SEC = 0.5;

export const createFlowStarter = (): VillageWorld => createFoundingVillage();

export const deckPublishKey = (deck: VillageDeckState): string => {
  const hand = deck.hand.map((card) => `${card.id}:${card.charges}`).join(",");
  return [
    deck.seed,
    hand,
    deck.cardsPlayed,
    deck.cycleCount,
    deck.cyclesRemaining,
    deck.coins,
    Math.round(deck.drawProgress * 20),
    Math.ceil(deck.duskRemaining),
    Math.floor(deck.dayElapsed),
  ].join("|");
};

export const nextDeckSeed = (current: number): number => {
  const mixed = (Math.floor(performance.now() * 1000) ^ ((current + 1) >>> 0) ^ 0x9e3779b9) >>> 0;
  return mixed === current ? (current + 1) >>> 0 : mixed;
};

const PEER_NAMES = ["Pip", "Moss", "Bram", "Lark", "Nell", "Wren", "Otto", "Ivy"] as const;
const PEER_COLORS = [
  "#e07a5f",
  "#7d9a78",
  "#e0a14a",
  "#4f7f9a",
  "#c46b4a",
  "#8b6b9a",
  "#d36b5f",
  "#3f8f78",
] as const;

export const cloneVillage = (world: VillageWorld): VillageWorld => structuredClone(world);

export const sameVillage = (a: VillageWorld, b: VillageWorld): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

export const readWsUrl = (): string | null => {
  const value = process.env.NEXT_PUBLIC_WS_SERVER;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const identityFor = (clientId: number): { name: string; color: string } => {
  const index = Math.abs(clientId) % PEER_NAMES.length;
  return {
    name: PEER_NAMES[index] ?? "Pip",
    color: PEER_COLORS[index] ?? "#e07a5f",
  };
};

export const readCursor = (
  state: Record<string, unknown>
): { gx: number; gz: number; name?: string; color?: string } | null => {
  const cursor = state.villageCursor;
  if (!cursor || typeof cursor !== "object") return null;
  const record = cursor as Record<string, unknown>;
  const { gx, gz } = record;
  if (typeof gx !== "number" || typeof gz !== "number") return null;
  if (!Number.isInteger(gx) || !Number.isInteger(gz)) return null;
  if (gx < 0 || gz < 0 || gx >= VILLAGE_GRID_SIZE || gz >= VILLAGE_GRID_SIZE) return null;
  const name = typeof record.name === "string" ? record.name : undefined;
  const color = typeof record.color === "string" ? record.color : undefined;
  return { gx, gz, name, color };
};

export const samePeers = (a: VillagePeerCursor[], b: VillagePeerCursor[]): boolean => {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (!left || !right) return false;
    if (
      left.clientId !== right.clientId ||
      left.gx !== right.gx ||
      left.gz !== right.gz ||
      left.name !== right.name ||
      left.color !== right.color
    ) {
      return false;
    }
  }
  return true;
};

export const trimSnapshots = (stack: VillageWorld[]) => {
  if (stack.length > HISTORY_LIMIT) {
    stack.splice(0, stack.length - HISTORY_LIMIT);
  }
};

export const trimGroups = (stack: VillageCommand[][]) => {
  if (stack.length > HISTORY_LIMIT) {
    stack.splice(0, stack.length - HISTORY_LIMIT);
  }
};

export const trimUndoManager = (undoManager: Y.UndoManager) => {
  if (undoManager.undoStack.length > HISTORY_LIMIT) {
    undoManager.undoStack.splice(0, undoManager.undoStack.length - HISTORY_LIMIT);
  }
  if (undoManager.redoStack.length > HISTORY_LIMIT) {
    undoManager.redoStack.splice(0, undoManager.redoStack.length - HISTORY_LIMIT);
  }
};
