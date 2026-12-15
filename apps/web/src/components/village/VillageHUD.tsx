import {
  memo,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Bell,
  Check,
  ChevronDown,
  Coins,
  Compass,
  Heart,
  Grid2X2,
  Map,
  Moon,
  Pause,
  RotateCcw,
  RotateCw,
  Sun,
  Users,
} from "lucide-react";
import {
  getBuildingSpec,
  getDawnChapter,
  getDawnCoinBreakdown,
  getThreatKindHint,
  getThreatKindLabel,
  isDuskWaveCleared,
  VILLAGE_CARD_DEFS,
  type GridCoord,
  type PastoralThreatKind,
  type VillageBuildingKind,
  type VillageCard,
  type VillageColorId,
  type VillageCommand,
  type VillageDawnBoon,
  type VillageDawnBoonId,
  type VillageDeckState,
  type VillageDiagnostics,
  type VillageMode,
  type VillagePresetId,
  type VillageSimState,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import { FlowHandDock } from "@/components/village/VillageCardDock";
import { VillageDawnBoonModal } from "@/components/village/VillageDawnBoonModal";
import { VillageForecastPopover } from "@/components/village/VillageForecastPopover";
import { VillageInspector } from "@/components/village/VillageInspector";
import { VillageRulesPopover } from "@/components/village/VillageRulesPopover";
import { VillageRunOverModal } from "@/components/village/VillageRunOverModal";
import { VillageSandboxDock } from "@/components/village/VillageSandboxDock";
import {
  CONNECTION_BADGE,
  createRoomId,
  FOCUS,
  GLASS,
  ISLANDS,
  segmentClass,
  SPEEDS,
} from "@/components/village/hudTheme";
import type {
  VillageBreachBanner,
  VillageConnectionStatus,
  VillageDawnBanner,
  VillageSimSpeed,
  VillageTerraBrush,
  VillageTool,
} from "@/components/village/useVillageStore";

const CAMERA_NUDGE = cn(
  "inline-flex h-9 w-9 items-center justify-center rounded-full text-[#5c5146] hover:bg-white/80",
  FOCUS
);

const THREAT_SHORT: Record<PastoralThreatKind, string> = {
  mist: "Mist",
  bramble: "Bramble",
  crows: "Crows",
  surge: "Surge",
};

const incomingThreats = (
  buoys: VillageSimState["combat"]["buoys"]
): PastoralThreatKind[] => {
  const seen = new Set<PastoralThreatKind>();
  const kinds: PastoralThreatKind[] = [];
  for (const buoy of buoys) {
    const kind = buoy.threatKind ?? "mist";
    if (seen.has(kind)) continue;
    seen.add(kind);
    kinds.push(kind);
  }
  return kinds;
};

function PlayStatusStrip({
  world,
  deckState,
  simState,
  diagnostics,
  heartsPulse,
  timeOfDay,
  onRingDuskBell,
  onFocusJam,
  forecastOpen,
  forecastButtonRef,
  onToggleForecast,
}: {
  world: VillageWorld;
  deckState: VillageDeckState;
  simState: VillageSimState;
  diagnostics: VillageDiagnostics;
  heartsPulse: boolean;
  timeOfDay: VillageTimeOfDay;
  onRingDuskBell: () => void;
  onFocusJam: () => void;
  forecastOpen: boolean;
  forecastButtonRef: RefObject<HTMLButtonElement | null>;
  onToggleForecast: () => void;
}) {
  const dawnIncome = getDawnCoinBreakdown(
    world,
    simState.combat.breachesThisWave,
    simState.combat.ruinedBuildingIds
  );
  const dawnIncomeBreakdown = [
    `Base +${dawnIncome.baseCoins}`,
    dawnIncome.buildingCoins > 0 ? `Buildings +${dawnIncome.buildingCoins}` : null,
    dawnIncome.synergyCoins > 0 ? `Synergies +${dawnIncome.synergyCoins}` : null,
    dawnIncome.ruinedBuildingCount > 0
      ? `${dawnIncome.ruinedBuildingCount} ruined (repairs at Dawn)`
      : null,
    dawnIncome.cleanDefenseBonus > 0
      ? `Clean Dusk +${dawnIncome.cleanDefenseBonus}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const villagerLabel = `${diagnostics.cottageCapacity} ${
    diagnostics.cottageCapacity === 1 ? "villager" : "villagers"
  }`;
  const jamCount = diagnostics.bottlenecks.length;
  const hearts = simState.combat.villageHearts;
  const maxHearts = simState.combat.maxHearts;
  const incoming = simState.combat.buoys.reduce(
    (sum, buoy) => sum + Math.max(0, buoy.raiderCount - buoy.spawnedCount),
    0
  );
  const raidersLeft = incoming + simState.combat.raiders.length;
  const waveCleared =
    deckState.duskRemaining > 0 && isDuskWaveCleared(simState.combat);
  const chapter = getDawnChapter(deckState.cycleCount);
  const duskThreats =
    timeOfDay !== "dusk" &&
    deckState.duskRemaining <= 0 &&
    simState.combat.buoys.length > 0
      ? incomingThreats(simState.combat.buoys)
      : [];
  const onlyThreat = duskThreats[0];
  const threatSummary =
    duskThreats.length === 1 && onlyThreat
      ? getThreatKindLabel(onlyThreat)
      : duskThreats.length > 1
      ? duskThreats.map((kind) => THREAT_SHORT[kind]).join(" · ")
      : "";
  const duskHint = duskThreats
    .map((kind) => getThreatKindHint(kind))
    .join(" · ");

  return (
    <div
      className={cn(
        GLASS,
        "pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-1.5 self-start rounded-full px-2 py-1"
      )}
    >
      <span
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#f8e3a4] px-2 py-1 text-[10px] font-semibold text-[#8a5a22]"
        title={`Next Dawn payout: +${dawnIncome.total} Coins (${dawnIncomeBreakdown}) · ${villagerLabel}`}
        aria-label={`${deckState.coins} Coins, +${dawnIncome.total} at Dawn`}
      >
        <Coins aria-hidden className="h-3 w-3" strokeWidth={1.75} />
        <span className="tabular-nums">{deckState.coins}</span>
        <span className="rounded-full bg-white/60 px-1.5 py-0.5 text-[9px] font-semibold text-[#7a4b10] tabular-nums">
          +{dawnIncome.total} Dawn
        </span>
      </span>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#fde4dc] px-2 py-1 text-[10px] font-semibold text-[#9a3529]",
          heartsPulse && "animate-pulse ring-2 ring-[#e15a4a]/80"
        )}
        title={`Town Hall HP (${hearts}/${maxHearts}) — protect the Town Hall to survive Dusk`}
        aria-label={`Town Hall ${hearts} of ${maxHearts} HP`}
      >
        <Heart
          aria-hidden
          className="h-3 w-3 fill-[#e15a4a] text-[#e15a4a]"
          strokeWidth={1.75}
        />
        <span className="tabular-nums">
          Hall {hearts}/{maxHearts}
        </span>
      </span>
      <button
        ref={forecastButtonRef}
        type="button"
        onClick={onToggleForecast}
        aria-expanded={forecastOpen}
        aria-haspopup="dialog"
        title={
          duskHint
            ? `Click for Wave ${simState.combat.wave} details (${incoming} incoming) · ${duskHint}`
            : `Click for Wave ${simState.combat.wave} details (${incoming} incoming)`
        }
        aria-label={`Wave ${simState.combat.wave}, ${incoming} incoming${
          threatSummary ? `, ${threatSummary}` : ""
        }. Click for details`}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#f3e6c8] px-2 py-1 text-[10px] font-semibold text-[#6d5430] transition hover:bg-[#ecd8ae]",
          forecastOpen && "ring-2 ring-[#d9b36c]",
          FOCUS
        )}
      >
        <span className="tabular-nums">Wave {simState.combat.wave}</span>
        {threatSummary ? (
          <span className="text-[#8a6a38]">· {threatSummary}</span>
        ) : (
          <span className="tabular-nums text-[#8a6a38]">· {incoming}</span>
        )}
        <ChevronDown
          aria-hidden
          className={cn(
            "h-3 w-3 text-[#8a6a38] transition-transform",
            forecastOpen && "rotate-180"
          )}
          strokeWidth={2}
        />
      </button>
      <span
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-white/70 px-2 py-1 text-[10px] font-semibold text-[#8a5a22]"
        title={chapter.subtitle}
      >
        Day {chapter.day} · {chapter.title}
      </span>
      {deckState.duskRemaining > 0 ? (
        <span
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#f8d48a] px-2 py-1 text-[10px] font-semibold text-[#7a4b10] shadow-[0_0_14px_rgba(244,176,74,0.75)]"
          aria-label={
            waveCleared
              ? "Wave cleared"
              : `Dusk, wave ${simState.combat.wave}, ${raidersLeft} ${
                  raidersLeft === 1 ? "raider" : "raiders"
                } remaining`
          }
        >
          <span className="tabular-nums">
            {waveCleared ? "Wave cleared!" : `Dusk · Wave ${simState.combat.wave}`}
          </span>
          {waveCleared ? null : (
            <span className="tabular-nums">
              {raidersLeft} {raidersLeft === 1 ? "raider" : "raiders"}
            </span>
          )}
        </span>
      ) : (
        <button
          type="button"
          title="Start Dusk now"
          aria-label="Start Dusk now"
          onClick={onRingDuskBell}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#f6da9c] px-2 py-1 text-[10px] font-semibold text-[#7a4b10] transition hover:bg-[#f2ca78]",
            FOCUS
          )}
        >
          <Bell aria-hidden className="h-3 w-3" strokeWidth={1.85} />
          <span>Ring Dusk</span>
        </button>
      )}
      {timeOfDay === "dusk" && jamCount > 0 ? (
        <button
          type="button"
          onClick={onFocusJam}
          aria-label={`${jamCount} Jam, show crowded road`}
          className={cn(
            "inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#f6c9a1] px-2 py-1 text-[10px] font-semibold text-[#9a4030] hover:bg-[#f3b98a]",
            FOCUS
          )}
        >
          {jamCount} Jam
        </button>
      ) : null}
    </div>
  );
}

export interface VillageHUDProps {
  painted: boolean;
  onTogglePaint: () => void;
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
  playKitCards: VillageCard[];
  selectedCardId: string | null;
  onSelectCard: (cardId: string | null) => void;
  onCycleCard: (cardId: string) => void;
  onRingDuskBell: () => void;
  dawnBanner: VillageDawnBanner | null;
  breachBanner: VillageBreachBanner | null;
  onLocateBreach: (gx: number, gz: number) => void;
  onFocusJam: () => void;
  onRotateCamera: (deltaRadians: number) => void;
  onPlanCamera: () => void;
  onResetCamera: () => void;
  world: VillageWorld;
  simState: VillageSimState;
  inspectedCell: GridCoord | null;
  setInspectedCell: (cell: GridCoord | null) => void;
  upgradeBuildingAt: (cell: GridCoord) => boolean;
  dawnBoonChoices: [VillageDawnBoon, VillageDawnBoon] | null;
  onPickDawnBoon: (boonId: VillageDawnBoonId) => void;
  victoryReached: boolean;
  onContinueEndless: () => void;
  forecastOpen: boolean;
  onForecastOpenChange: (open: boolean) => void;
  onRestartRun: () => void;
  onSwitchToSandbox: () => void;
  children?: ReactNode;
}

export const VillageHUD = memo(function VillageHUD({
  painted,
  onTogglePaint,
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
  playKitCards,
  selectedCardId,
  onSelectCard,
  onCycleCard,
  onRingDuskBell,
  dawnBanner,
  breachBanner,
  onLocateBreach,
  onFocusJam,
  onRotateCamera,
  onPlanCamera,
  onResetCamera,
  world,
  simState,
  inspectedCell,
  setInspectedCell,
  upgradeBuildingAt,
  dawnBoonChoices,
  onPickDawnBoon,
  victoryReached,
  onContinueEndless,
  forecastOpen,
  onForecastOpenChange,
  onRestartRun,
  onSwitchToSandbox,
  children,
}: VillageHUDProps) {
  const router = useRouter();
  const inRoom = typeof roomId === "string" && roomId.length > 0;
  const [copied, setCopied] = useState(false);
  const [islandsOpen, setIslandsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const islandsButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [forecastPos, setForecastPos] = useState({ top: 0, left: 0 });
  const forecastButtonRef = useRef<HTMLButtonElement>(null);
  const forecastRef = useRef<HTMLDivElement>(null);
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
      const left = Math.max(
        12,
        Math.min(rect.left, window.innerWidth - width - 12)
      );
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

  useEffect(() => {
    if (!forecastOpen) return;
    const place = () => {
      const rect = forecastButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 320;
      const left = Math.max(
        12,
        Math.min(rect.left, window.innerWidth - width - 12)
      );
      setForecastPos({ top: rect.bottom + 8, left });
    };
    place();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onForecastOpenChange(false);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (forecastButtonRef.current?.contains(target)) return;
      if (forecastRef.current?.contains(target)) return;
      onForecastOpenChange(false);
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
  }, [forecastOpen, onForecastOpenChange]);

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
            <button
              type="button"
              role="menuitem"
              className={cn(
                "flex h-11 w-full items-center rounded-xl px-3 text-sm font-semibold text-[#495f4d] hover:bg-white/80",
                FOCUS
              )}
              onClick={() => {
                setIslandsOpen(false);
                onTogglePaint();
              }}
            >
              {painted ? "Switch to 3D models" : "Switch to watercolor"}
            </button>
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

  const forecastPortal =
    forecastOpen && typeof document !== "undefined"
      ? createPortal(
          <VillageForecastPopover
            popoverRef={forecastRef}
            position={forecastPos}
            world={world}
            simState={simState}
            isDusk={timeOfDay === "dusk" || deckState.duskRemaining > 0}
            onLocateShore={onLocateBreach}
            onRingDuskBell={onRingDuskBell}
            onClose={() => onForecastOpenChange(false)}
          />,
          document.body
        )
      : null;

  const breachLabel = breachBanner
    ? getBuildingSpec(breachBanner.buildingKind).label
    : "";
  const unlockedText =
    dawnBanner?.unlockedKinds && dawnBanner.unlockedKinds.length > 0
      ? ` · Unlocked: ${dawnBanner.unlockedKinds
          .map((kind) => VILLAGE_CARD_DEFS[kind].label)
          .join(", ")}`
      : "";
  const dawnMessage = dawnBanner
    ? `Dawn ${dawnBanner.cycle}${
        typeof dawnBanner.coinsEarned === "number" && dawnBanner.coinsEarned > 0
          ? ` · +${dawnBanner.coinsEarned} coins`
          : ""
      }${unlockedText}${
        dawnBanner.fortBonus > 0 ? ` · +${dawnBanner.fortBonus} fortress` : ""
      }`
    : "";

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col">
      <div className="flex flex-col gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))]">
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
            <div
              className={cn(GLASS, "flex items-center gap-1 rounded-full p-1")}
            >
              <div
                role="radiogroup"
                aria-label="Mode"
                className="flex items-center"
              >
                {(["flow", "sandbox"] as const).map((next) => (
                  <button
                    key={next}
                    type="button"
                    role="radio"
                    aria-checked={mode === next}
                    onClick={() => {
                      if (mode !== next)
                        onDispatch({ type: "set_mode", mode: next });
                    }}
                    className={segmentClass(mode === next)}
                  >
                    {next === "flow" ? "Play" : "Sandbox"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            className={cn(
              GLASS,
              "pointer-events-auto ml-auto flex shrink-0 items-center rounded-full p-1"
            )}
          >
            <div
              role="radiogroup"
              aria-label="Simulation speed"
              className="flex items-center"
            >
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
                    <Pause
                      aria-hidden
                      className="h-[18px] w-[18px]"
                      strokeWidth={1.75}
                    />
                  ) : null}
                  {item.label}
                </button>
              ))}
            </div>
            {mode === "sandbox" ? (
              <>
                <span aria-hidden className="mx-1 h-6 w-px bg-[#e4d6c4]" />
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({
                      type: "set_time_of_day",
                      timeOfDay: timeOfDay === "day" ? "dusk" : "day",
                    })
                  }
                  aria-label={
                    timeOfDay === "day" ? "Switch to dusk" : "Switch to day"
                  }
                  className={cn(segmentClass(false), "px-3")}
                >
                  {timeOfDay === "day" ? (
                    <Sun
                      aria-hidden
                      className="h-[18px] w-[18px]"
                      strokeWidth={1.75}
                    />
                  ) : (
                    <Moon
                      aria-hidden
                      className="h-[18px] w-[18px]"
                      strokeWidth={1.75}
                    />
                  )}
                  {timeOfDay === "day" ? "Day" : "Dusk"}
                </button>
              </>
            ) : null}
            <span aria-hidden className="mx-1 h-6 w-px bg-[#e4d6c4]" />
            <VillageRulesPopover />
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
            className={cn(
              GLASS,
              segmentClass(islandsOpen),
              "h-11 rounded-full px-3"
            )}
          >
            <Map aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
            Islands
            <ChevronDown
              aria-hidden
              className={cn(
                "h-4 w-4 transition-transform",
                islandsOpen && "rotate-180"
              )}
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
            className={cn(
              GLASS,
              "inline-flex h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold",
              FOCUS
            )}
          >
            {copied ? (
              <Check
                aria-hidden
                className="h-[18px] w-[18px] text-[#2f7d4a]"
                strokeWidth={1.75}
              />
            ) : (
              <Users
                aria-hidden
                className="h-[18px] w-[18px]"
                strokeWidth={1.75}
              />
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

        {mode === "flow" ? (
          <PlayStatusStrip
            world={world}
            deckState={deckState}
            simState={simState}
            diagnostics={diagnostics}
            heartsPulse={breachBanner !== null}
            timeOfDay={timeOfDay}
            onRingDuskBell={onRingDuskBell}
            onFocusJam={onFocusJam}
            forecastOpen={forecastOpen}
            forecastButtonRef={forecastButtonRef}
            onToggleForecast={() => {
              setIslandsOpen(false);
              onForecastOpenChange(!forecastOpen);
            }}
          />
        ) : null}

        {children ? (
          <div className="pointer-events-auto self-start">{children}</div>
        ) : null}

        {mode === "flow" && breachBanner ? (
          <div
            className="pointer-events-none flex justify-center px-3 pt-1"
            role="status"
            aria-live="assertive"
          >
            <button
              type="button"
              onClick={() => onLocateBreach(breachBanner.gx, breachBanner.gz)}
              className={cn(
                FOCUS,
                "pointer-events-auto inline-flex max-w-lg items-center gap-2 rounded-2xl border border-[#e7b2a8] bg-[#fff1ee]/95 px-3.5 py-1.5 text-left text-xs font-semibold text-[#8d2f2a] shadow-[0_8px_24px_rgba(225,90,74,0.28)] backdrop-blur-md"
              )}
              aria-label={`Raider hit your ${breachLabel}. 1 heart lost, ${breachBanner.heartsLeft} left. Locate`}
            >
              <span className="min-w-0">
                Raider hit your {breachLabel}! −1 ♥ — build a Watchtower or Wall
                near the red buoy
              </span>
              <span className="bg-white/85 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#c65d42]">
                Locate
              </span>
            </button>
          </div>
        ) : null}

        {dawnBanner ? (
          <div className="pointer-events-none flex justify-center px-3 pt-1">
            <p
              role="status"
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#f4d48a] bg-[#fff1cc] px-3.5 py-1.5 text-center text-xs font-semibold text-[#7a4b10] shadow-[0_8px_24px_rgba(244,176,74,0.45)]"
            >
              <span className="truncate">{dawnMessage}</span>
            </p>
          </div>
        ) : null}
      </div>

      <div className={cn(
        "pb-safe mt-auto flex w-full items-end gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]",
        mode === "flow" && "max-sm:flex-col-reverse max-sm:gap-7"
      )}>
        <div className="flex w-full min-w-0 flex-1 flex-col items-center gap-2">
          {mode === "flow" && inspectedCell ? (
            <div className="w-full max-w-md">
              <VillageInspector
                cell={inspectedCell}
                world={world}
                simState={simState}
                coins={deckState.coins}
                onClose={() => setInspectedCell(null)}
                onUpgrade={() => upgradeBuildingAt(inspectedCell)}
              />
            </div>
          ) : null}
          {mode === "flow" ? (
            <FlowHandDock
              deckState={deckState}
              playKitCards={playKitCards}
              selectedCardId={selectedCardId}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={onUndo}
              onRedo={onRedo}
              onSelectCard={onSelectCard}
              onCycleCard={onCycleCard}
            />
          ) : null}
          {mode === "sandbox" ? (
            <VillageSandboxDock
              tool={tool}
              setTool={setTool}
              buildKind={buildKind}
              setBuildKind={setBuildKind}
              buildColor={buildColor}
              setBuildColor={setBuildColor}
              terraBrush={terraBrush}
              setTerraBrush={setTerraBrush}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={onUndo}
              onRedo={onRedo}
            />
          ) : null}
        </div>
        <div
          className={cn(
            GLASS,
            "pointer-events-auto relative mb-0.5 flex shrink-0 items-center gap-0.5 rounded-full p-1"
          )}
          role="group"
          aria-label="Camera"
        >
          <button
            type="button"
            title="Planning view"
            aria-label="Planning view"
            onClick={onPlanCamera}
            className={cn(
              CAMERA_NUDGE,
              "min-h-11 w-auto gap-1.5 px-3 text-xs font-semibold",
              mode === "flow"
                ? "sm:absolute sm:bottom-full sm:right-0 sm:mb-2 sm:bg-[#fffaf0]/95"
                : cn(GLASS, "absolute bottom-full right-0 mb-2")
            )}
          >
            <Grid2X2 aria-hidden className="h-4 w-4" strokeWidth={1.75} />
            Plan
          </button>
          <button
            type="button"
            aria-label="Rotate camera left"
            onClick={() => onRotateCamera(-Math.PI / 4)}
            className={CAMERA_NUDGE}
          >
            <RotateCcw aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Rotate camera right"
            onClick={() => onRotateCamera(Math.PI / 4)}
            className={CAMERA_NUDGE}
          >
            <RotateCw aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Recenter camera"
            title="Return to island view"
            onClick={onResetCamera}
            className={CAMERA_NUDGE}
          >
            <Compass aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
      {islandsMenu}
      {forecastPortal}
      {mode === "flow" && simState.combat.gameOver ? (
        <VillageRunOverModal
          dawnsSurvived={deckState.cycleCount}
          raidersRepelled={simState.combat.raidersDefeated}
          peakVillagers={diagnostics.cottageCapacity}
          onRestartRun={onRestartRun}
          onSwitchToSandbox={onSwitchToSandbox}
        />
      ) : mode === "flow" && victoryReached ? (
        <VillageRunOverModal
          victory
          dawnsSurvived={deckState.cycleCount}
          raidersRepelled={simState.combat.raidersDefeated}
          peakVillagers={diagnostics.cottageCapacity}
          dawnIncome={
            dawnBanner?.coinsEarned ??
            getDawnCoinBreakdown(
              world,
              simState.combat.breachesThisWave,
              simState.combat.ruinedBuildingIds
            ).total
          }
          onRestartRun={onRestartRun}
          onContinueEndless={onContinueEndless}
        />
      ) : mode === "flow" && dawnBoonChoices ? (
        <VillageDawnBoonModal
          choices={dawnBoonChoices}
          cycleCount={deckState.cycleCount}
          onPickBoon={onPickDawnBoon}
        />
      ) : null}
    </div>
  );
});
