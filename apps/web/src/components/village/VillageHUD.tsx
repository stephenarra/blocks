import {
  memo,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  BrickWall,
  Castle,
  Check,
  ChevronDown,
  Eraser,
  Flower2,
  Hammer,
  House,
  Map,
  Moon,
  Mountain,
  Pause,
  Redo2,
  RefreshCw,
  Route,
  Sprout,
  Store,
  Sun,
  Trees,
  Undo2,
  Users,
  Waves,
  Wind,
  type LucideIcon,
} from "lucide-react";
import {
  CARDS_PER_DUSK,
  EMPTY_HAND_REFILL_SEC,
  VILLAGE_CARD_DEFS,
  VILLAGE_COLOR_SPECS,
  VILLAGE_COLORS,
  type VillageBuildingKind,
  type VillageCardKind,
  type VillageColorId,
  type VillageCommand,
  type VillageDeckState,
  type VillageDiagnostics,
  type VillageMode,
  type VillagePresetId,
  type VillageTimeOfDay,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import type {
  VillageConnectionStatus,
  VillageSimSpeed,
  VillageTerraBrush,
  VillageTool,
} from "@/components/village/useVillageStore";

const GLASS =
  "border border-white/70 bg-[rgba(255,248,238,0.78)] text-[#3c342c] shadow-[0_10px_28px_rgba(72,52,32,0.12)] backdrop-blur-xl";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#c65d42]";

const ROOM_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

const TOOLS: {
  id: VillageTool;
  label: string;
  hint: string;
  icon: LucideIcon;
}[] = [
  {
    id: "path",
    label: "Path",
    hint: "Drag to draw · Slide back to undo · Cross water for a bridge",
    icon: Route,
  },
  {
    id: "build",
    label: "Build",
    hint: "Tap to place · Drag up for floors · Tap to recolor",
    icon: Hammer,
  },
  {
    id: "wall",
    label: "Wall",
    hint: "Drag a wall · Cross it with a path to open a gate",
    icon: BrickWall,
  },
  {
    id: "terra",
    label: "Terra",
    hint: "Drag to paint meadow, hill, water, trees, or flowers",
    icon: Mountain,
  },
  {
    id: "erase",
    label: "Erase",
    hint: "Drag to clear paths, walls, trees, and buildings",
    icon: Eraser,
  },
];

const ISLANDS: { preset: VillagePresetId; label: string }[] = [
  { preset: "meadow_island", label: "Meadow Island" },
  { preset: "twin_rivers", label: "Twin Rivers" },
  { preset: "harbor_cove", label: "Harbor Cove" },
  { preset: "hilltop_keep", label: "Hilltop Keep" },
];

const BUILD_KINDS: {
  kind: VillageBuildingKind;
  label: string;
  icon: LucideIcon;
}[] = [
  { kind: "cottage", label: "Cottage", icon: House },
  { kind: "market", label: "Market", icon: Store },
  { kind: "mill", label: "Mill", icon: Wind },
  { kind: "tower", label: "Tower", icon: Castle },
];

const TERRA_BRUSHES: {
  brush: VillageTerraBrush;
  label: string;
  icon: LucideIcon;
}[] = [
  { brush: "meadow", label: "Meadow", icon: Sprout },
  { brush: "hill", label: "Hill", icon: Mountain },
  { brush: "water", label: "Water", icon: Waves },
  { brush: "trees", label: "Trees", icon: Trees },
  { brush: "flowers", label: "Flowers", icon: Flower2 },
];

const CARD_ICONS: Record<VillageCardKind, LucideIcon> = {
  cobble_road: Route,
  stone_bridge: Waves,
  cottage: House,
  market: Store,
  windmill: Wind,
  stone_wall: BrickWall,
  watchtower: Castle,
  pine_grove: Trees,
  terrace_hill: Mountain,
};

const CONNECTION_BADGE: Record<
  VillageConnectionStatus,
  { dot: string; pulse: boolean; label: (peerCount: number) => string }
> = {
  connected: {
    dot: "bg-emerald-500",
    pulse: false,
    label: (peerCount) => `Live · ${peerCount}`,
  },
  "local-tabs": {
    dot: "bg-teal-500",
    pulse: false,
    label: (peerCount) => `Tabs · ${peerCount}`,
  },
  connecting: {
    dot: "bg-amber-500",
    pulse: true,
    label: () => "Syncing…",
  },
  local: {
    dot: "bg-[#b7aa9c]",
    pulse: false,
    label: () => "Local",
  },
};

const SPEEDS: { speed: VillageSimSpeed; label: string }[] = [
  { speed: 0, label: "Pause" },
  { speed: 1, label: "1×" },
  { speed: 2, label: "2×" },
];

const createRoomId = (): string => {
  let suffix = "";
  const push = (index: number) => {
    suffix += ROOM_ALPHABET[index % ROOM_ALPHABET.length] ?? "a";
  };
  try {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) push(byte);
  } catch {
    for (let index = 0; index < 6; index += 1) {
      push(Math.floor(Math.random() * ROOM_ALPHABET.length));
    }
  }
  return `village-${suffix}`;
};

const segmentClass = (active: boolean) =>
  cn(
    "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors",
    FOCUS,
    active
      ? "bg-white text-[#3c342c] shadow-[0_1px_2px_rgba(72,52,32,0.16)]"
      : "text-[#6f6458] hover:bg-white/55"
  );

function ChargePips({ charges, max }: { charges: number; max: number }) {
  return (
    <span className="flex h-2 items-center justify-center gap-1" aria-hidden>
      {Array.from({ length: max }, (_, index) => (
        <span
          key={index}
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            index < charges
              ? "bg-[#c65d42]"
              : "border border-[#c65d42]/40 bg-transparent"
          )}
        />
      ))}
    </span>
  );
}

function FlowHandDock({
  deckState,
  selectedCardId,
  servedCount,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectCard,
  onCycleCard,
}: {
  deckState: VillageDeckState;
  selectedCardId: string | null;
  servedCount: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectCard: (cardId: string | null) => void;
  onCycleCard: (cardId: string) => void;
}) {
  const selected =
    deckState.hand.find((card) => card.id === selectedCardId) ?? null;
  const hint = selected
    ? VILLAGE_CARD_DEFS[selected.kind].subtitle
    : "Tap a card, then tap a glowing tile on the island";
  const drawPct = Math.round(
    Math.min(1, Math.max(0, deckState.drawProgress)) * 100
  );
  const cardsToDusk =
    CARDS_PER_DUSK - (deckState.cardsPlayed % CARDS_PER_DUSK);
  const refill =
    deckState.hand.length === 0
      ? Math.min(
          1,
          Math.max(0, deckState.emptyRefillTimer / EMPTY_HAND_REFILL_SEC)
        )
      : 0;

  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <div
        className={cn(
          GLASS,
          "pointer-events-auto flex w-full flex-wrap items-center gap-1.5 rounded-2xl px-2 py-1.5"
        )}
      >
        <div className="flex min-w-[9.5rem] flex-1 items-center gap-1.5">
          <span className="shrink-0 whitespace-nowrap text-[10px] font-semibold text-[#6b5f54]">
            <span className="tabular-nums text-[#3c342c]">{servedCount}</span>{" "}
            deliveries
          </span>
          <div
            className="h-1.5 min-w-[2.75rem] flex-1 overflow-hidden rounded-full bg-[#eadfce]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={drawPct}
            aria-label="Delivery to card draw"
          >
            <div
              className="h-full rounded-full bg-[#e2b15a] transition-[width] duration-500 ease-out"
              style={{ width: `${drawPct}%` }}
            />
          </div>
        </div>
        {deckState.duskRemaining > 0 ? (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#f8d48a] px-2 py-1 text-[10px] font-semibold text-[#7a4b10] shadow-[0_0_14px_rgba(244,176,74,0.75)]">
            Dusk Tide · {Math.ceil(deckState.duskRemaining)}s
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white/55 px-2 py-1 text-[10px] font-medium text-[#7a6e62]">
            {cardsToDusk} cards to Dusk
            {deckState.cycleCount > 0 ? (
              <span className="font-semibold text-[#8a5a22]">
                Dawn {deckState.cycleCount}
              </span>
            ) : null}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center">
          <button
            type="button"
            aria-label="Undo"
            onClick={onUndo}
            disabled={!canUndo}
            className={cn(segmentClass(false), "w-11 px-0 disabled:opacity-40")}
          >
            <Undo2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Redo"
            onClick={onRedo}
            disabled={!canRedo}
            className={cn(segmentClass(false), "w-11 px-0 disabled:opacity-40")}
          >
            <Redo2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {deckState.hand.length === 0 ? (
        <div
          className={cn(
            GLASS,
            "pointer-events-auto w-full rounded-[1.6rem] px-4 py-3"
          )}
        >
          <p className="text-center text-xs font-medium text-[#7a6e62]">
            Dealing next card…
          </p>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eadfce]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(refill * 100)}
            aria-label="Dealing next card"
          >
            <div
              className="h-full rounded-full bg-[#e2b15a] transition-[width] duration-200 ease-out"
              style={{ width: `${Math.round(refill * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <div
          role="group"
          aria-label="Card hand"
          className={cn(
            GLASS,
            "pointer-events-auto flex w-full items-stretch gap-1.5 rounded-[1.6rem] p-1.5 pt-2.5"
          )}
        >
          {deckState.hand.map((card) => {
            const def = VILLAGE_CARD_DEFS[card.kind];
            const Icon = CARD_ICONS[card.kind];
            const isSelected = card.id === selectedCardId;
            const swatch = card.color
              ? VILLAGE_COLOR_SPECS[card.color].roofHex
              : null;
            return (
              <div
                key={card.id}
                className={cn(
                  "relative min-w-0 flex-1",
                  isSelected && "z-10 -translate-y-1.5"
                )}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={
                    card.maxCharges > 1
                      ? `${def.label}, ${card.charges} of ${card.maxCharges}`
                      : def.label
                  }
                  onClick={() => onSelectCard(card.id)}
                  className={cn(
                    "flex h-full min-h-[5.25rem] w-full flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-center transition-colors",
                    FOCUS,
                    isSelected
                      ? "bg-[#fff6e8] text-[#3c342c] shadow-[0_10px_22px_rgba(198,93,66,0.16)] ring-2 ring-[#c65d42]"
                      : "bg-white/40 text-[#4d433a] hover:bg-white/70"
                  )}
                >
                  <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  {swatch ? (
                    <span
                      aria-hidden
                      className="h-2 w-5 rounded-full shadow-[inset_0_0_0_1px_rgba(60,52,44,0.16)]"
                      style={{ backgroundColor: swatch }}
                    />
                  ) : null}
                  <span className="line-clamp-2 w-full text-[11px] font-semibold leading-tight">
                    {def.label}
                  </span>
                  {card.maxCharges > 1 ? (
                    <ChargePips charges={card.charges} max={card.maxCharges} />
                  ) : null}
                </button>
                {isSelected ? (
                  <button
                    type="button"
                    aria-label={`Cycle ${def.label}`}
                    onClick={() => onCycleCard(card.id)}
                    className={cn(
                      "absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#c65d42] shadow-[0_4px_10px_rgba(72,52,32,0.16)]",
                      FOCUS
                    )}
                  >
                    <RefreshCw aria-hidden className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <p
        className="pointer-events-none w-full truncate rounded-full bg-[rgba(255,248,238,0.72)] px-3 py-1.5 text-center text-[11px] font-medium text-[#7a6e62] shadow-[0_4px_16px_rgba(72,52,32,0.08)] backdrop-blur-md sm:text-xs"
        title={hint}
      >
        {hint}
      </p>
    </div>
  );
}

export interface VillageHUDProps {
  roomId?: string | null;
  tool: VillageTool;
  setTool: (tool: VillageTool) => void;
  buildKind: VillageBuildingKind;
  setBuildKind: (kind: VillageBuildingKind) => void;
  buildColor: VillageColorId;
  setBuildColor: (color: VillageColorId) => void;
  terraBrush: VillageTerraBrush;
  setTerraBrush: (brush: VillageTerraBrush) => void;
  speed: VillageSimSpeed;
  setSpeed: (speed: VillageSimSpeed) => void;
  mode: VillageMode;
  timeOfDay: VillageTimeOfDay;
  diagnostics: VillageDiagnostics;
  peerCount: number;
  connectionStatus: VillageConnectionStatus;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDispatch: (command: VillageCommand) => void;
  deckState: VillageDeckState;
  selectedCardId: string | null;
  servedCount: number;
  onSelectCard: (cardId: string | null) => void;
  onCycleCard: (cardId: string) => void;
  children?: ReactNode;
}

export const VillageHUD = memo(function VillageHUD({
  roomId,
  tool,
  setTool,
  buildKind,
  setBuildKind,
  buildColor,
  setBuildColor,
  terraBrush,
  setTerraBrush,
  speed,
  setSpeed,
  mode,
  timeOfDay,
  diagnostics,
  peerCount,
  connectionStatus,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onDispatch,
  deckState,
  selectedCardId,
  servedCount,
  onSelectCard,
  onCycleCard,
  children,
}: VillageHUDProps) {
  const router = useRouter();
  const inRoom = typeof roomId === "string" && roomId.length > 0;
  const [copied, setCopied] = useState(false);
  const [islandsOpen, setIslandsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const islandsButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const hint = TOOLS.find((item) => item.id === tool)?.hint ?? "";
  const crowded = diagnostics.bottlenecks.length > 0;
  const connectionBadge = CONNECTION_BADGE[connectionStatus];
  const connectionLabel = connectionBadge.label(peerCount);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!islandsOpen) return;
    const place = () => {
      const rect = islandsButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 208;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      setMenuPos({ top: rect.bottom + 8, left });
    };
    place();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIslandsOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (islandsButtonRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIslandsOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [islandsOpen]);

  const share = async () => {
    const id = inRoom && roomId ? roomId : createRoomId();
    const url = `${window.location.origin}/village/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
    if (!inRoom) await router.push(`/village/${id}`);
  };

  const chooseIsland = (preset: VillagePresetId) => {
    setIslandsOpen(false);
    onDispatch({ type: "load_preset", preset });
  };

  const islandsMenu =
    islandsOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Islands"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 w-52 rounded-2xl border border-white/70 bg-[rgba(255,248,238,0.96)] p-1 shadow-[0_16px_40px_rgba(72,52,32,0.16)] backdrop-blur-xl"
          >
            {ISLANDS.map((island) => (
              <button
                key={island.preset}
                type="button"
                role="menuitem"
                onClick={() => chooseIsland(island.preset)}
                className={cn(
                  "flex h-11 w-full items-center rounded-xl px-3 text-left text-sm font-medium text-[#3c342c] hover:bg-white/80",
                  FOCUS
                )}
              >
                {island.label}
              </button>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col">
      <div className="flex flex-col gap-2 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex min-w-0 flex-wrap items-center gap-2">
            <Link
              href="/"
              aria-label="Village, back home"
              className={cn(
                GLASS,
                "inline-flex h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold tracking-tight",
                FOCUS
              )}
            >
              <span aria-hidden className="h-2 w-2 rounded-full bg-[#c65d42]" />
              Village
            </Link>
            <div className={cn(GLASS, "flex items-center gap-1 rounded-full p-1")}>
              <div role="radiogroup" aria-label="Mode" className="flex items-center">
                {(["flow", "sandbox"] as const).map((next) => (
                  <button
                    key={next}
                    type="button"
                    role="radio"
                    aria-checked={mode === next}
                    onClick={() => {
                      if (mode !== next) onDispatch({ type: "set_mode", mode: next });
                    }}
                    className={segmentClass(mode === next)}
                  >
                    {next === "flow" ? "Play" : "Sandbox"}
                  </button>
                ))}
              </div>
              {mode === "flow" ? (
                <span className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#f4e4c4] px-3 text-xs font-semibold text-[#8a5a22]">
                  {crowded ? (
                    <span
                      role="img"
                      aria-label="Bottleneck"
                      className="h-2 w-2 rounded-full bg-amber-500"
                    />
                  ) : null}
                  <span className="tabular-nums">{diagnostics.servedCount}</span>
                  served
                </span>
              ) : null}
            </div>
          </div>

          <div
            className={cn(
              GLASS,
              "pointer-events-auto ml-auto flex shrink-0 items-center rounded-full p-1"
            )}
          >
            <div role="radiogroup" aria-label="Simulation speed" className="flex items-center">
              {SPEEDS.map((item) => (
                <button
                  key={item.speed}
                  type="button"
                  role="radio"
                  aria-checked={speed === item.speed}
                  onClick={() => setSpeed(item.speed)}
                  className={segmentClass(speed === item.speed)}
                >
                  {item.speed === 0 ? (
                    <Pause aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  ) : null}
                  {item.label}
                </button>
              ))}
            </div>
            <span aria-hidden className="mx-1 h-6 w-px bg-[#e4d6c4]" />
            <button
              type="button"
              onClick={() =>
                onDispatch({
                  type: "set_time_of_day",
                  timeOfDay: timeOfDay === "day" ? "dusk" : "day",
                })
              }
              aria-label={timeOfDay === "day" ? "Switch to dusk" : "Switch to day"}
              className={cn(segmentClass(false), "px-3")}
            >
              {timeOfDay === "day" ? (
                <Sun aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
              ) : (
                <Moon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
              )}
              {timeOfDay === "day" ? "Day" : "Dusk"}
            </button>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            ref={islandsButtonRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={islandsOpen}
            onClick={() => {
              if (islandsOpen) {
                setIslandsOpen(false);
                return;
              }
              const rect = islandsButtonRef.current?.getBoundingClientRect();
              if (rect) {
                const width = 208;
                const left = Math.max(
                  12,
                  Math.min(rect.left, window.innerWidth - width - 12)
                );
                setMenuPos({ top: rect.bottom + 8, left });
              }
              setIslandsOpen(true);
            }}
            className={cn(GLASS, segmentClass(islandsOpen), "h-11 rounded-full px-3")}
          >
            <Map aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
            Islands
            <ChevronDown
              aria-hidden
              className={cn("h-4 w-4 transition-transform", islandsOpen && "rotate-180")}
              strokeWidth={1.75}
            />
          </button>
          <button
            type="button"
            onClick={() => void share()}
            aria-label={
              copied
                ? "Link copied"
                : inRoom
                  ? `Copy co-op link, ${connectionLabel}`
                  : "Start a co-op room and copy the link"
            }
            className={cn(GLASS, "inline-flex h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold", FOCUS)}
          >
            {copied ? (
              <Check aria-hidden className="h-[18px] w-[18px] text-[#2f7d4a]" strokeWidth={1.75} />
            ) : (
              <Users aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
            )}
            Co-op
            {inRoom ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/75 px-2 py-0.5">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    connectionBadge.dot,
                    connectionBadge.pulse && "animate-pulse"
                  )}
                />
                <span className="text-xs font-semibold">{connectionLabel}</span>
              </span>
            ) : null}
          </button>
          <span className="sr-only" aria-live="polite">
            {copied ? "Link copied" : ""}
          </span>
        </div>

        {children ? (
          <div className="pointer-events-auto self-start">{children}</div>
        ) : null}
      </div>

      <div className="pb-safe mt-auto flex w-full flex-col items-center gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        {mode === "flow" ? (
          <FlowHandDock
            deckState={deckState}
            selectedCardId={selectedCardId}
            servedCount={servedCount}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
            onSelectCard={onSelectCard}
            onCycleCard={onCycleCard}
          />
        ) : null}
        {mode === "sandbox" && tool === "build" ? (
          <div
            className={cn(
              GLASS,
              "pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            )}
          >
            {BUILD_KINDS.map((item) => {
              const Icon = item.icon;
              const selected = buildKind === item.kind;
              return (
                <button
                  key={item.kind}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setBuildKind(item.kind)}
                  className={segmentClass(selected)}
                >
                  <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  {item.label}
                </button>
              );
            })}
            <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-[#e4d6c4]" />
            {VILLAGE_COLORS.map((color) => {
              const spec = VILLAGE_COLOR_SPECS[color];
              const selected = buildColor === color;
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={spec.label}
                  aria-pressed={selected}
                  onClick={() => setBuildColor(color)}
                  className={cn(
                    "h-11 w-11 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgba(60,52,44,0.18)]",
                    FOCUS,
                    selected && "ring-2 ring-[#3c342c] ring-offset-2 ring-offset-[#f6efe4]"
                  )}
                  style={{ backgroundColor: spec.roofHex }}
                />
              );
            })}
          </div>
        ) : null}

        {mode === "sandbox" && tool === "terra" ? (
          <div
            className={cn(
              GLASS,
              "pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            )}
          >
            {TERRA_BRUSHES.map((item) => {
              const Icon = item.icon;
              const selected = terraBrush === item.brush;
              return (
                <button
                  key={item.brush}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTerraBrush(item.brush)}
                  className={segmentClass(selected)}
                >
                  <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {mode === "sandbox" ? (
          <p
            className="pointer-events-none w-max max-w-[calc(100vw-1.5rem)] truncate rounded-full bg-[rgba(255,248,238,0.72)] px-3 py-1.5 text-center text-[11px] font-medium text-[#7a6e62] shadow-[0_4px_16px_rgba(72,52,32,0.08)] backdrop-blur-md sm:text-xs"
            title={hint}
          >
            {hint}
          </p>
        ) : null}

        {mode === "sandbox" ? (
          <div
            role="toolbar"
            aria-label="Village tools"
            className={cn(
              GLASS,
              "pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            )}
          >
            {TOOLS.map((item) => {
              const Icon = item.icon;
              const selected = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTool(item.id)}
                  className={segmentClass(selected)}
                >
                  <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  {item.label}
                </button>
              );
            })}
            <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-[#e4d6c4]" />
            <button
              type="button"
              aria-label="Undo"
              onClick={onUndo}
              disabled={!canUndo}
              className={cn(segmentClass(false), "w-11 px-0 disabled:opacity-40")}
            >
              <Undo2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label="Redo"
              onClick={onRedo}
              disabled={!canRedo}
              className={cn(segmentClass(false), "w-11 px-0 disabled:opacity-40")}
            >
              <Redo2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          </div>
        ) : null}
      </div>
      {islandsMenu}
    </div>
  );
});
