"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import {
  Cake,
  ChevronDown,
  Cog,
  Compass,
  Eraser,
  Eye,
  Flame,
  Flower2,
  Hammer,
  Leaf,
  Menu,
  Moon,
  Pause,
  Ship,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  Warehouse,
} from "lucide-react";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

import { getVillageSettingsStore } from "@/lib/settings/stores";
import { useSettingsStore } from "@/lib/settings/useSettings";
import type { villageMacro } from "@blocks/core";

import { MacroChronicleDetails } from "./MacroChronicle";

import { VILLAGE_COMPACT_BREAKPOINT } from "./cameraFocus";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  VILLAGE_LAYOUT_IDS,
  getVillageAreaDefinition,
  normalizeVillageLayout,
  villageLayoutLabel,
} from "./layouts";
import { parseVillageQuery } from "./query";
import type {
  VillageSceneApi,
  VillageSceneStatus,
  VillageSimSpeed,
  VillageTool,
} from "./scene";
import {
  createRuntimeAlmanacBuffer,
  observeRuntimeAdaptability,
  observeRuntimeWorldBeats,
  observeVillageSiteEvolution,
  recordRuntimeAlmanacEntry,
  type VillageAlmanacEntry,
} from "./runtime";
import { VillageAlmanacPanel } from "./VillageAlmanacPanel";
import { VillageLoading } from "./VillageLoading";
import { VillagePaperOverlay } from "./villageChrome";
import styles from "./VillageHud.module.css";
import {
  InkCottageIcon,
  InkCrossingIcon,
  InkDockIcon,
  InkGardenIcon,
  InkHillIcon,
  InkMeadowIcon,
  InkRoadIcon,
  InkStoreIcon,
  InkVillagersIcon,
  InkWallIcon,
  InkWaterIcon,
} from "./villageHudIcons";
import {
  DEFAULT_VILLAGE_TOOL,
  INITIAL_TOOL_BY_DRAWER,
  VILLAGE_HUD_DRAWERS,
  formatVillageDay,
  getVillageDrawer,
  getVillageTool,
  getVillageToolForDrawer,
  villageToolDrawer,
  type VillageHudDrawer,
  type VillageToolIconKey,
} from "./villageHudModel";
import {
  readStoredVillageLayout,
  startNewVillageGame,
} from "./villageHudSession";

const INITIAL_STATUS: VillageSceneStatus = {
  seed: 42,
  preset: DEFAULT_VILLAGE_LAYOUT_ID,
  layoutLabel: villageLayoutLabel(DEFAULT_VILLAGE_LAYOUT_ID),
  shortageArchetype: null,
  shortageLabel: null,
  simTime: 0,
  simSpeed: 1,
  tool: DEFAULT_VILLAGE_TOOL,
  hudHidden: false,
  ecosystem: true,
  landscape: true,
  emergent: true,
  bridgeOpen: true,
  bridgeCell: { x: 10, z: 15 },
  canUndo: false,
  canRedo: false,
  residentCount: 0,
  walkingCount: 0,
  censusPopulation: 0,
  trades: [],
  carryingCount: 0,
  deliveries: 0,
  workLabel: null,
  activityHeadline: null,
  graphSummary: "",
  hoverLabel: null,
  presentationSeasonLabel: "Bloom",
  presentationDayPhase: "Day",
  presentationTimeOfDay: "day",
  autoAdvanceSeasons: true,
  presentationDusk: 0,
};

const TIME_OF_DAY_CONTROLS: ReadonlyArray<{
  value: "dawn" | "day" | "dusk" | "night";
  label: string;
  Icon: ComponentType<{ className?: string }>;
}> = [
  { value: "dawn", label: "Dawn", Icon: Sunrise },
  { value: "day", label: "Day", Icon: Sun },
  { value: "dusk", label: "Dusk", Icon: Sunset },
  { value: "night", label: "Night", Icon: Moon },
];

function seasonIcon(label: string): ComponentType<{ className?: string }> {
  const lower = label.toLowerCase();
  if (lower.includes("winter") || lower.includes("frost")) return Snowflake;
  if (lower.includes("autumn") || lower.includes("harvest")) return Leaf;
  if (lower.includes("summer") || lower.includes("sun")) return Sun;
  return Flower2;
}

const SPEED_CONTROLS: ReadonlyArray<{
  speed: VillageSimSpeed;
  label: string;
  hint: string;
}> = [
  { speed: 0, label: "Pause", hint: "Pause the village" },
  { speed: 1, label: "1×", hint: "Watch at 1×" },
  { speed: 2, label: "2×", hint: "Watch at 2×" },
  { speed: 4, label: "4×", hint: "Watch at 4×" },
];

type HudIconComponent = ComponentType<{ className?: string }>;

const TOOL_ICONS: Record<VillageToolIconKey, HudIconComponent> = {
  look: Eye,
  clear: Eraser,
  cottage: InkCottageIcon,
  garden: InkGardenIcon,
  store: InkStoreIcon,
  dock: InkDockIcon,
  road: InkRoadIcon,
  wall: InkWallIcon,
  crossing: InkCrossingIcon,
  meadow: InkMeadowIcon,
  hill: InkHillIcon,
  water: InkWaterIcon,
  workshop: Hammer,
  bakery: Cake,
  boathouse: Ship,
  mill: Cog,
  smokehouse: Flame,
  kiln: Warehouse,
};

type MenuScreen = "root" | "new-game" | "settings";

function NewGamePanel({
  status,
  query,
}: {
  status: VillageSceneStatus;
  query: ReturnType<typeof parseVillageQuery>;
}) {
  const [selectedLayout, setSelectedLayout] = useState(() =>
    normalizeVillageLayout(status.preset)
  );
  const [seedInput, setSeedInput] = useState(String(status.seed));

  const handleStart = (): void => {
    const parsed = Number.parseInt(seedInput, 10);
    const seed =
      Number.isFinite(parsed) && parsed > 0 ? parsed : status.seed || 42;
    startNewVillageGame({ ...query, seed }, selectedLayout);
  };

  return (
    <div className={styles.settingsPanel}>
      <div className={styles.newGameSection}>
        <div className={styles.newGameSectionTitle}>Map</div>
        <div className={styles.mapOptionList} role="radiogroup" aria-label="Map">
          {VILLAGE_LAYOUT_IDS.map((layoutId) => {
            const area = getVillageAreaDefinition(layoutId);
            const selected = selectedLayout === layoutId;
            return (
              <button
                key={layoutId}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`${styles.mapOption} ${selected ? styles.mapOptionSelected : ""}`}
                onClick={() => setSelectedLayout(layoutId)}
              >
                <span className={styles.mapOptionLabel}>{area.label}</span>
                <span className={styles.mapOptionDesc}>{area.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      <details className={styles.advancedDetails}>
        <summary className={styles.advancedSummary}>Advanced</summary>
        <div className={styles.advancedBody}>
          <label className={styles.seedField}>
            <span className={styles.settingsLabel}>Seed</span>
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              className={styles.seedInput}
              value={seedInput}
              onChange={(event) => setSeedInput(event.target.value)}
              aria-label="Village seed"
            />
          </label>
        </div>
      </details>

      <button
        type="button"
        className={styles.startGameBtn}
        onClick={handleStart}
      >
        Start game
      </button>
    </div>
  );
}

function VillageSettingsPanel() {
  const { settings, updateSettings } = useSettingsStore(getVillageSettingsStore());

  return (
    <div className={styles.settingsPanel}>
      <Field className={styles.settingsField}>
        <div className={styles.settingsFieldCopy}>
          <FieldLabel className={styles.settingsLabel}>
            Background simulation
          </FieldLabel>
          <FieldDescription className={styles.settingsHint}>
            Run the settlement sim on a Web Worker so the village stays smooth
            at higher speeds. Reload the page to apply.
          </FieldDescription>
        </div>
        <Switch
          checked={settings.simWorker}
          onCheckedChange={(checked) => updateSettings({ simWorker: checked })}
          aria-label="Background simulation"
        >
          <SwitchThumb />
        </Switch>
      </Field>
      <button
        type="button"
        className={styles.menuRow}
        onClick={() => window.location.reload()}
      >
        Reload village
      </button>
    </div>
  );
}

function useIsCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return false;
    }
    return window.matchMedia(
      `(max-width: ${VILLAGE_COMPACT_BREAKPOINT}px)`
    ).matches;
  });

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const media = window.matchMedia(
      `(max-width: ${VILLAGE_COMPACT_BREAKPOINT}px)`
    );
    const update = (): void => setCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return compact;
}

function LedgerRows({ status }: { status: VillageSceneStatus }) {
  const rows: Array<[string, string]> = [
    ["Villagers", String(status.censusPopulation)],
    ["Trades", status.trades.length > 0 ? status.trades.join(", ") : "None yet"],
    ["Deliveries", String(status.deliveries)],
  ];
  if (status.activityHeadline) {
    rows.splice(1, 0, ["Now", status.activityHeadline]);
  }
  if (status.workLabel) {
    rows.splice(status.activityHeadline ? 2 : 1, 0, [
      "Building toward",
      status.workLabel,
    ]);
  }
  if (status.shortageLabel) rows.push(["Shortage", status.shortageLabel]);
  if (!status.bridgeOpen) rows.push(["Crossing", "Closed"]);
  return (
    <dl className={styles.ledgerGrid}>
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt className={styles.ledgerTerm}>{term}</dt>
          <dd className={styles.ledgerValue}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function VillageStatsPanel({
  status,
  macroSummary,
  compact,
}: {
  status: VillageSceneStatus;
  macroSummary: villageMacro.MacroStepSummary | null;
  compact: boolean;
}) {
  const title = status.layoutLabel.trim() || "Village";
  const body = (
    <>
      <span className={styles.statsTitle}>
        {title}
        {macroSummary ? ` · Era ${macroSummary.era}` : ""}
      </span>
      <span className={styles.statsRow}>
        <span className={styles.statsItem} title="Villagers">
          <InkVillagersIcon className={styles.iconSm} aria-hidden="true" />
          {status.censusPopulation}
        </span>
        <span className={styles.statsItem} title="Delivered">
          {status.deliveries} delivered
        </span>
        <ChevronDown className={styles.chevron} aria-hidden="true" />
      </span>
    </>
  );

  if (compact) {
    return (
      <Drawer>
        <DrawerTrigger className={`${styles.card} ${styles.statsCard}`}>
          {body}
        </DrawerTrigger>
        <DrawerBackdrop className={styles.drawerBackdrop} />
        <DrawerContent className={`${styles.card} ${styles.drawerPanel}`}>
          <DrawerTitle className={styles.menuTitle}>Town stats</DrawerTitle>
          <DrawerDescription className={styles.menuDescription}>
            How the village is getting along.
          </DrawerDescription>
          <LedgerRows status={status} />
          {macroSummary && <MacroChronicleDetails summary={macroSummary} />}
          <DrawerClose className={styles.ledgerClose}>Close</DrawerClose>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover>
      <PopoverTrigger className={`${styles.card} ${styles.statsCard}`}>
        {body}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        className={`${styles.card} ${styles.menuPanel}`}
      >
        <PopoverTitle className={styles.menuTitle}>Town stats</PopoverTitle>
        <PopoverDescription className={styles.menuDescription}>
          How the village is getting along.
        </PopoverDescription>
        <LedgerRows status={status} />
        {macroSummary && <MacroChronicleDetails summary={macroSummary} />}
      </PopoverContent>
    </Popover>
  );
}

function VillageGameMenu({
  status,
  compact,
  query,
  onHideHud,
}: {
  status: VillageSceneStatus;
  compact: boolean;
  query: ReturnType<typeof parseVillageQuery>;
  onHideHud: () => void;
}) {
  const [screen, setScreen] = useState<MenuScreen>("root");
  const resetScreen = (): void => setScreen("root");

  const menuBody = (
    <>
      {screen === "root" && (
        <ul className={styles.menuList}>
          <li>
            <button
              type="button"
              className={styles.menuRow}
              onClick={() => setScreen("new-game")}
            >
              New game
            </button>
          </li>
          <li>
            <button
              type="button"
              className={styles.menuRow}
              onClick={() => setScreen("settings")}
            >
              Settings
            </button>
          </li>
          <li>
            <button
              type="button"
              className={styles.menuRow}
              onClick={() => {
                onHideHud();
                resetScreen();
              }}
            >
              Hide HUD
            </button>
          </li>
        </ul>
      )}
      {screen === "new-game" && (
        <>
          <button
            type="button"
            className={`${styles.menuRow} ${styles.menuBack}`}
            onClick={() => setScreen("root")}
          >
            ← Back
          </button>
          <NewGamePanel status={status} query={query} />
        </>
      )}
      {screen === "settings" && (
        <>
          <button
            type="button"
            className={`${styles.menuRow} ${styles.menuBack}`}
            onClick={() => setScreen("root")}
          >
            ← Back
          </button>
          <VillageSettingsPanel />
        </>
      )}
    </>
  );

  const trigger = (
    <button
      type="button"
      className={styles.roundBtn}
      aria-label="Village menu"
      aria-haspopup="dialog"
    >
      <Menu className={styles.icon} aria-hidden="true" />
    </button>
  );

  if (compact) {
    return (
      <Drawer onOpenChange={(open) => !open && resetScreen()}>
        <DrawerTrigger render={trigger} />
        <DrawerBackdrop className={styles.drawerBackdrop} />
        <DrawerContent className={`${styles.card} ${styles.menuPanel}`}>
          <DrawerTitle className={styles.menuTitle}>Menu</DrawerTitle>
          <DrawerDescription className={styles.menuDescription}>
            Start fresh, pick a map, or tune the simulation.
          </DrawerDescription>
          {menuBody}
          <DrawerClose className={styles.ledgerClose}>Close</DrawerClose>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover onOpenChange={(open) => !open && resetScreen()}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        className={`${styles.card} ${styles.menuPanel}`}
      >
        <PopoverTitle className={styles.menuTitle}>Menu</PopoverTitle>
        <PopoverDescription className={styles.menuDescription}>
          Start fresh, pick a map, or tune the simulation.
        </PopoverDescription>
        {menuBody}
      </PopoverContent>
    </Popover>
  );
}

export interface VillageHudProps {
  search: string;
  almanacEntries?: readonly VillageAlmanacEntry[];
}

export default function VillageHud({
  search,
  almanacEntries,
}: VillageHudProps) {
  const query = parseVillageQuery(search);
  const compactViewport = useIsCompactViewport();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const apiRef = useRef<VillageSceneApi | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [macroSummary, setMacroSummary] = useState<villageMacro.MacroStepSummary | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const poll = () => {
      const getter = (window as typeof window & {
        __villageMacroSummary?: () => villageMacro.MacroStepSummary;
      }).__villageMacroSummary;
      if (getter) {
        setMacroSummary(getter());
      }
    };
    poll();
    const id = window.setInterval(poll, 500);
    return () => window.clearInterval(id);
  }, []);
  const [status, setStatus] = useState<VillageSceneStatus>(() => {
    const seed = query.seed ?? INITIAL_STATUS.seed;
    return {
      ...INITIAL_STATUS,
      seed,
      layoutLabel: villageLayoutLabel(query.layout),
      hudHidden: query.hudHidden,
    };
  });
  const [hudHidden, setHudHidden] = useState(query.hudHidden);
  const [restoreChipVisible, setRestoreChipVisible] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<VillageHudDrawer>("build");
  const [rememberedTools, setRememberedTools] = useState<
    Record<VillageHudDrawer, VillageTool>
  >(() => ({ ...INITIAL_TOOL_BY_DRAWER }));

  const statusRef = useRef(status);
  statusRef.current = status;
  const hudHiddenRef = useRef(hudHidden);
  hudHiddenRef.current = hudHidden;
  const restoreChipVisibleRef = useRef(restoreChipVisible);
  restoreChipVisibleRef.current = restoreChipVisible;
  const almanacBufferRef = useRef(createRuntimeAlmanacBuffer());
  const tensionStateRef = useRef<
    ReturnType<typeof observeRuntimeWorldBeats>["tension"] | undefined
  >(undefined);
  const tradeBoatPhaseRef = useRef<string | null>(null);
  const activeTensionRef = useRef<string | null>(null);
  const evolutionStageRef = useRef<string | null>(null);
  const [liveAlmanacEntries, setLiveAlmanacEntries] = useState<
    readonly VillageAlmanacEntry[]
  >([]);

  const pushAlmanacEntry = useCallback((entry: VillageAlmanacEntry) => {
    almanacBufferRef.current = recordRuntimeAlmanacEntry(
      almanacBufferRef.current,
      entry
    );
    setLiveAlmanacEntries(almanacBufferRef.current.entries);
  }, []);

  const handleStatus = useCallback(
    (next: VillageSceneStatus) => {
      const previous = statusRef.current;
      const tick = Math.round(next.simTime * 50);

      // Observe deterministic world beats (trade boat schedule & gentle tensions)
      const beats = observeRuntimeWorldBeats(
        next.simTime,
        tensionStateRef.current
      );
      tensionStateRef.current = beats.tension;
      if (
        tradeBoatPhaseRef.current !== null &&
        tradeBoatPhaseRef.current !== beats.tradeBoat.phase
      ) {
        if (beats.tradeBoat.phase === "docked") {
          pushAlmanacEntry({
            tick,
            kind: "trade_boat",
            targetId: null,
            summary: "Trade boat docked at the harbor.",
          });
        } else if (beats.tradeBoat.phase === "away") {
          pushAlmanacEntry({
            tick,
            kind: "trade_boat",
            targetId: null,
            summary: "Trade boat set sail.",
          });
        }
      }
      tradeBoatPhaseRef.current = beats.tradeBoat.phase;

      const tensionKind = beats.tension.active?.kind ?? null;
      if (tensionKind !== activeTensionRef.current) {
        if (tensionKind) {
          pushAlmanacEntry({
            tick,
            kind: "tension",
            targetId: tensionKind,
            summary: `World beat: ${tensionKind.replace(/_/g, " ")}.`,
          });
        }
        activeTensionRef.current = tensionKind;
      }

      const evolution = observeVillageSiteEvolution({
        activeAgeSeconds: next.simTime,
      });
      if (
        evolutionStageRef.current !== null &&
        evolutionStageRef.current !== evolution.polishStage
      ) {
        pushAlmanacEntry({
          tick,
          kind: "evolution",
          targetId: evolution.polishStage,
          summary: `Village reached ${evolution.polishStage} stage (${evolution.polishSockets.length} craft details).`,
        });
      }
      evolutionStageRef.current = evolution.polishStage;

      if (previous.simTime > 0 || next.simTime > 0) {
        if (previous.bridgeOpen !== next.bridgeOpen) {
          const summary = next.bridgeOpen
            ? "Crossing opened for travel."
            : observeRuntimeAdaptability({
                fromId: next.bridgeCell
                  ? `${next.bridgeCell.x},${next.bridgeCell.z}`
                  : "crossing",
                toId: "harbor",
                directCost: 1,
                detourCost: 3,
                count: 1,
                blockers: [],
              }).almanacSummary ?? "Crossing closed — detouring.";
          pushAlmanacEntry({
            tick,
            kind: "crossing",
            targetId: next.bridgeCell
              ? `${next.bridgeCell.x},${next.bridgeCell.z}`
              : null,
            summary,
          });
        }
        if (next.censusPopulation > previous.censusPopulation) {
          pushAlmanacEntry({
            tick,
            kind: "population",
            targetId: null,
            summary: `Village grew to ${next.censusPopulation} residents.`,
          });
        }
        if (next.trades.length > previous.trades.length) {
          const added = next.trades.filter(
            (trade) => !previous.trades.includes(trade)
          );
          if (added.length > 0) {
            pushAlmanacEntry({
              tick,
              kind: "trade",
              targetId: added[0] ?? null,
              summary: `New trade established: ${added.join(", ")}.`,
            });
          }
        }
        if (
          next.presentationSeasonLabel !== previous.presentationSeasonLabel &&
          previous.simTime > 0
        ) {
          pushAlmanacEntry({
            tick,
            kind: "season",
            targetId: next.presentationSeasonLabel,
            summary: `${next.presentationSeasonLabel} arrived.`,
          });
        }
        if (
          next.shortageLabel !== previous.shortageLabel &&
          previous.simTime > 0
        ) {
          pushAlmanacEntry({
            tick,
            kind: "shortage",
            targetId: next.shortageArchetype ?? null,
            summary: next.shortageLabel
              ? `Shortage: ${next.shortageLabel}.`
              : "Shortage resolved.",
          });
        }
        if (
          next.deliveries > previous.deliveries &&
          (next.deliveries === 1 || next.deliveries % 5 === 0)
        ) {
          pushAlmanacEntry({
            tick,
            kind: "delivery",
            targetId: null,
            summary: `${next.deliveries} deliveries completed.`,
          });
        }
      }

      setStatus((previous) => {
      if (
        previous.seed === next.seed &&
        previous.simTime === next.simTime &&
        previous.preset === next.preset &&
        previous.layoutLabel === next.layoutLabel &&
        previous.shortageArchetype === next.shortageArchetype &&
        previous.shortageLabel === next.shortageLabel &&
        previous.simSpeed === next.simSpeed &&
        previous.tool === next.tool &&
        previous.hudHidden === next.hudHidden &&
        previous.ecosystem === next.ecosystem &&
        previous.landscape === next.landscape &&
        previous.emergent === next.emergent &&
        previous.bridgeOpen === next.bridgeOpen &&
        previous.canUndo === next.canUndo &&
        previous.canRedo === next.canRedo &&
        previous.residentCount === next.residentCount &&
        previous.walkingCount === next.walkingCount &&
        previous.censusPopulation === next.censusPopulation &&
        previous.trades.join() === next.trades.join() &&
        previous.carryingCount === next.carryingCount &&
        previous.deliveries === next.deliveries &&
        previous.workLabel === next.workLabel &&
        previous.activityHeadline === next.activityHeadline &&
        previous.graphSummary === next.graphSummary &&
        previous.hoverLabel === next.hoverLabel &&
        previous.bridgeCell?.x === next.bridgeCell?.x &&
        previous.bridgeCell?.z === next.bridgeCell?.z &&
        previous.presentationSeasonLabel === next.presentationSeasonLabel &&
        previous.presentationDayPhase === next.presentationDayPhase &&
        previous.presentationTimeOfDay === next.presentationTimeOfDay &&
        previous.autoAdvanceSeasons === next.autoAdvanceSeasons &&
        Math.round(previous.presentationDusk * 16) ===
          Math.round(next.presentationDusk * 16)
      ) {
        return previous;
      }
      return next;
    });
  }, [pushAlmanacEntry]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSceneReady(false);
    let api: VillageSceneApi | null = null;
    let cancelled = false;
    let active = true;
    void (async () => {
      const { mountVillageScene } = await import("./scene");
      if (cancelled || !active || !canvasRef.current) return;
      try {
        const hasUrlLayout =
          new URLSearchParams(query.search).has("layout");
        const resolvedLayout = hasUrlLayout
          ? query.layout
          : (readStoredVillageLayout() ?? query.layout);
        api = await mountVillageScene(canvas, {
          seed: query.seed ?? undefined,
          layout: resolvedLayout,
          hudHidden: query.hudHidden,
          seasonOverride: query.seasonOverride,
          onStatus: handleStatus,
          onReady: () => {
            if (!cancelled) setSceneReady(true);
          },
        });
        if (cancelled) {
          api.dispose();
          api = null;
          return;
        }
        apiRef.current = api;
      } catch {
        if (!cancelled) setSceneReady(false);
      }
    })();
    return () => {
      cancelled = true;
      active = false;
      apiRef.current = null;
      api?.dispose();
      setSceneReady(false);
    };
  }, [
    handleStatus,
    query.hudHidden,
    query.layout,
    query.search,
    query.seed,
    query.seasonOverride,
  ]);

  useEffect(() => {
    apiRef.current?.setHudHidden(hudHidden);
  }, [hudHidden]);

  useEffect(() => {
    const drawer = villageToolDrawer(status.tool);
    if (drawer) {
      setActiveDrawer(drawer);
      setRememberedTools((previous) =>
        previous[drawer] === status.tool
          ? previous
          : { ...previous, [drawer]: status.tool }
      );
    }
  }, [status.tool]);

  useEffect(() => {
    if (!hudHidden) {
      setRestoreChipVisible(false);
      return;
    }
    const revealRestoreChip = (event: PointerEvent): void => {
      if (restoreChipVisibleRef.current) return;
      restoreChipVisibleRef.current = true;
      setRestoreChipVisible(true);
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("pointerdown", revealRestoreChip, true);
    return () =>
      window.removeEventListener("pointerdown", revealRestoreChip, true);
  }, [hudHidden]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key.toLowerCase() === "h") {
        event.preventDefault();
        const next = !hudHiddenRef.current;
        if (next) {
          restoreChipVisibleRef.current = false;
          setRestoreChipVisible(false);
        }
        setHudHidden(next);
        return;
      }
      if (event.code === "Space" || event.key === " ") {
        const tag = target?.tagName;
        if (
          tag === "BUTTON" ||
          tag === "A" ||
          target?.getAttribute("role") === "button"
        ) {
          return;
        }
        event.preventDefault();
        const current = statusRef.current.simSpeed;
        apiRef.current?.setSimSpeed(current === 0 ? 1 : 0);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const setSpeed = (speed: VillageSimSpeed): void => {
    apiRef.current?.setSimSpeed(speed);
  };

  const setTool = (tool: VillageTool): void => {
    const drawer = villageToolDrawer(tool);
    if (drawer) {
      setRememberedTools((previous) =>
        previous[drawer] === tool ? previous : { ...previous, [drawer]: tool }
      );
    }
    apiRef.current?.setTool(tool);
  };

  const selectDrawer = (drawer: VillageHudDrawer): void => {
    setActiveDrawer(drawer);
    const nextTool =
      rememberedTools[drawer] ?? getVillageToolForDrawer(drawer);
    if (statusRef.current.tool !== nextTool) {
      setTool(nextTool);
    }
  };

  const handleToolValueChange = (values: string[]): void => {
    const next = values[0] as VillageTool | undefined;
    if (!next || next === statusRef.current.tool) {
      apiRef.current?.setTool(DEFAULT_VILLAGE_TOOL);
      return;
    }
    setTool(next);
  };

  const hideHud = (): void => {
    restoreChipVisibleRef.current = false;
    setRestoreChipVisible(false);
    setHudHidden(true);
  };

  const showHud = (): void => {
    restoreChipVisibleRef.current = false;
    setRestoreChipVisible(false);
    setHudHidden(false);
  };

  const drawerDefinition = getVillageDrawer(activeDrawer);
  const activeTool =
    status.tool === DEFAULT_VILLAGE_TOOL ? null : status.tool;
  const toolDefinition = activeTool
    ? getVillageTool(activeTool)
    : getVillageTool(DEFAULT_VILLAGE_TOOL);
  const hintText =
    status.tool === DEFAULT_VILLAGE_TOOL
      ? status.hoverLabel
      : (status.hoverLabel ?? toolDefinition.hint);
  const dayLabel = formatVillageDay(status.simTime);
  const toolToggleValue = activeTool ? [activeTool] : [];
  const activeTimeOption =
    TIME_OF_DAY_CONTROLS.find(
      (option) => option.value === status.presentationTimeOfDay
    ) ?? TIME_OF_DAY_CONTROLS[1]!;
  const ActiveTimeIcon = activeTimeOption.Icon;
  const ActiveSeasonIcon = seasonIcon(status.presentationSeasonLabel);

  return (
    <div className={styles.shell}>
      {!sceneReady && <VillageLoading />}
      <canvas
        ref={canvasRef}
        aria-label="Village building sandbox"
        className={styles.canvas}
        style={{
          cursor:
            status.tool === "look"
              ? "grab"
              : status.tool === "clear"
                ? "pointer"
                : "crosshair",
        }}
      />

      {!hudHidden && (
        <>
          <VillagePaperOverlay dusk={status.presentationDusk > 0.42} />
          <div className={`${styles.corner} ${styles.cornerLeft}`}>
            <VillageGameMenu
              status={status}
              compact={compactViewport}
              query={query}
              onHideHud={hideHud}
            />
            <VillageAlmanacPanel
              entries={almanacEntries ?? liveAlmanacEntries}
            />
          </div>
          <div className={`${styles.corner} ${styles.cornerRight}`}>
            <VillageStatsPanel
              status={status}
              macroSummary={macroSummary}
              compact={compactViewport}
            />
            <div className={`${styles.card} ${styles.timeCard}`}>
              <span className={styles.clock} aria-label="Village day">
                {dayLabel}
              </span>
              {status.simSpeed === 0 && (
                <span className={styles.pausedTag}>Paused</span>
              )}
              <ToggleGroup
                className={styles.speedGroup}
                aria-label="Village sim speed"
                value={[String(status.simSpeed)]}
                deselectable={false}
                onValueChange={(values) => {
                  const match = SPEED_CONTROLS.find(
                    (option) => String(option.speed) === values[0]
                  );
                  if (match) setSpeed(match.speed);
                }}
              >
                {SPEED_CONTROLS.map((option) => (
                  <Toggle
                    key={option.speed}
                    value={String(option.speed)}
                    aria-label={option.label}
                    title={option.hint}
                    className={styles.speedToggle}
                  >
                    {option.speed === 0 ? (
                      <Pause className={styles.iconSm} aria-hidden="true" />
                    ) : (
                      option.label
                    )}
                  </Toggle>
                ))}
              </ToggleGroup>
              <span className={styles.barDivider} aria-hidden="true" />
              <Popover>
                <PopoverTrigger
                  className={styles.iconDropdownBtn}
                  aria-label={`Time of day: ${activeTimeOption.label}`}
                  title={`Time of day: ${activeTimeOption.label}`}
                >
                  <ActiveTimeIcon className={styles.iconSm} aria-hidden="true" />
                  <span>{activeTimeOption.label}</span>
                  <ChevronDown className={styles.chevron} aria-hidden="true" />
                </PopoverTrigger>
                <PopoverContent
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className={`${styles.card} ${styles.dropdownPanel}`}
                >
                  <PopoverTitle className={styles.dropdownTitle}>
                    Time of day
                  </PopoverTitle>
                  <ToggleGroup
                    className={styles.dropdownList}
                    aria-label="Visual time of day"
                    value={[status.presentationTimeOfDay]}
                    deselectable={false}
                    onValueChange={(values) => {
                      const match = TIME_OF_DAY_CONTROLS.find(
                        (option) => option.value === values[0]
                      );
                      if (match) apiRef.current?.setTimeOfDay(match.value);
                    }}
                  >
                    {TIME_OF_DAY_CONTROLS.map((option) => {
                      const Icon = option.Icon;
                      return (
                        <Toggle
                          key={option.value}
                          value={option.value}
                          aria-label={`Set time of day to ${option.label}`}
                          className={styles.dropdownOption}
                        >
                          <Icon className={styles.iconSm} aria-hidden="true" />
                          <span>{option.label}</span>
                        </Toggle>
                      );
                    })}
                  </ToggleGroup>
                </PopoverContent>
              </Popover>
              <Popover>
                <PopoverTrigger
                  className={styles.iconDropdownBtn}
                  aria-label={`Season: ${status.presentationSeasonLabel}`}
                  title={`Season: ${status.presentationSeasonLabel}`}
                >
                  <ActiveSeasonIcon className={styles.iconSm} aria-hidden="true" />
                  <span>{status.presentationSeasonLabel}</span>
                  <ChevronDown className={styles.chevron} aria-hidden="true" />
                </PopoverTrigger>
                <PopoverContent
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className={`${styles.card} ${styles.dropdownPanel}`}
                >
                  <PopoverTitle className={styles.dropdownTitle}>
                    {status.presentationSeasonLabel}
                  </PopoverTitle>
                  <PopoverDescription className={styles.dropdownHint}>
                    {status.presentationDayPhase} ·{" "}
                    {status.autoAdvanceSeasons
                      ? "Seasons advance automatically."
                      : "Season is locked."}
                  </PopoverDescription>
                  <div className={styles.dropdownRow}>
                    <span className={styles.dropdownLabel}>Auto-advance</span>
                    <Switch
                      checked={status.autoAdvanceSeasons}
                      aria-label="Auto-advance seasons"
                      onCheckedChange={(pressed) => {
                        apiRef.current?.setAutoAdvanceSeasons(pressed);
                      }}
                    >
                      <SwitchThumb />
                    </Switch>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
            <div className={`${styles.card} ${styles.historyCard}`}>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label="Focus camera: Overview"
                      onClick={() => apiRef.current?.focusOverview()}
                      className={styles.historyBtn}
                    />
                  }
                >
                  <Compass className={styles.iconSm} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="bottom" className={styles.tooltip}>
                  Overview
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
          <div className={styles.trayRoot}>
            {hintText && (
              <div className={styles.hintLine} aria-live="polite">
                {hintText}
              </div>
            )}
            <ToggleGroup
              className={styles.drawerTabs}
              aria-label="Drawers"
              value={[activeDrawer]}
              deselectable={false}
              onValueChange={(values) => {
                const next = values[0] as VillageHudDrawer | undefined;
                if (next) selectDrawer(next);
              }}
            >
              {VILLAGE_HUD_DRAWERS.map((drawer) => (
                <Toggle
                  key={drawer.id}
                  value={drawer.id}
                  aria-label={drawer.label}
                  className={styles.drawerTab}
                >
                  {drawer.label}
                </Toggle>
              ))}
            </ToggleGroup>
            <div className={`${styles.card} ${styles.trayCard}`}>
              <Toolbar aria-label="Village tools" className={styles.toolScroll}>
                <ToggleGroup
                  key={activeDrawer}
                  className={styles.toolGroup}
                  aria-label={`${drawerDefinition.label} tools`}
                  value={toolToggleValue}
                  deselectable
                  onValueChange={handleToolValueChange}
                >
                  {drawerDefinition.tools.map((toolId) => {
                    const definition = getVillageTool(toolId);
                    const Icon = TOOL_ICONS[definition.icon];
                    return (
                      <Tooltip key={toolId} delay={350}>
                        <TooltipTrigger
                          render={
                            <Toggle
                              value={toolId}
                              aria-label={definition.label}
                              className={styles.toolBtn}
                            />
                          }
                        >
                          <ToggleIcon>
                            <Icon className={styles.toolIcon} />
                          </ToggleIcon>
                          <span>{definition.label}</span>
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          sideOffset={8}
                          className={styles.tooltip}
                        >
                          {definition.title}
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </ToggleGroup>
              </Toolbar>
            </div>
          </div>
        </>
      )}

      {hudHidden && restoreChipVisible && (
        <button
          type="button"
          className={styles.restoreChip}
          onClick={showHud}
          aria-label="Show HUD"
        >
          <Eye className={styles.iconSm} aria-hidden="true" />
          <span>Show HUD</span>
        </button>
      )}
    </div>
  );
}