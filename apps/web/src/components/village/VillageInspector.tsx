import { useMemo } from "react";
import { X } from "lucide-react";
import {
  VILLAGE_COLOR_SPECS,
  buildVillagePathGraph,
  getBuildingAt,
  getBuildingCombatLimits,
  getBuildingSpec,
  getConnectedBuildingIds,
  getCottageCapacity,
  getTileAt,
  hasPlazaEntry,
  tileKey,
  type GridCoord,
  type VillageSimState,
  type VillageWorld,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import { FOCUS, GLASS } from "@/components/village/hudTheme";

const villagerLabel = (count: number): string =>
  `${count} ${count === 1 ? "villager" : "villagers"}`;

export function VillageInspector({
  cell,
  world,
  simState,
  coins,
  onClose,
  onUpgrade,
}: {
  cell: GridCoord;
  world: VillageWorld;
  simState: VillageSimState;
  coins: number;
  onClose: () => void;
  onUpgrade: () => void;
}) {
  const building = getBuildingAt(world, cell.gx, cell.gz);
  const tile = getTileAt(world, cell.gx, cell.gz);
  const bridge = !building && tile.terrain === "water" && tile.hasPath;
  const plazaActive = useMemo(() => {
    if (!building || building.kind !== "market") return false;
    return hasPlazaEntry(world, buildVillagePathGraph(world), building);
  }, [building, world]);
  const connectedIds = useMemo(() => getConnectedBuildingIds(world), [world]);

  const traffic = simState.tileTraffic[tileKey(cell.gx, cell.gz)] ?? 0;
  const onBottleneck = simState.bottlenecks.some(
    (entry) => entry.gx === cell.gx && entry.gz === cell.gz
  );

  if (!building && !bridge && !tile.hasPath) return null;

  if (!building && bridge) {
    const status =
      traffic >= 2
        ? "Crowded (0.62× speed) · Build a 2nd bridge to clear jams"
        : "Flowing smoothly";
    return (
      <section
        className={cn(GLASS, "pointer-events-auto w-full rounded-2xl px-3 py-2.5")}
        aria-label="Stone Bridge"
      >
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[#3c342c]">
            Stone Bridge
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-full text-[#6f6458] hover:bg-white/70",
              FOCUS
            )}
          >
            <X aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        </div>
        <p className="text-[11px] font-medium leading-snug text-[#6b5f54]">{status}</p>
      </section>
    );
  }

  if (!building) {
    const jammed = traffic >= 2 || onBottleneck;
    const title = jammed ? "Crowded Road" : "Cobble Road";
    const status = jammed
      ? `Crowded (${traffic} walkers) · Slowed to 0.8× speed. Add a parallel road or loop to clear the jam.`
      : "Flowing smoothly";
    return (
      <section
        className={cn(GLASS, "pointer-events-auto w-full rounded-2xl px-3 py-2.5")}
        aria-label={title}
      >
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[#3c342c]">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-full text-[#6f6458] hover:bg-white/70",
              FOCUS
            )}
          >
            <X aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        </div>
        <p className="text-[11px] font-medium leading-snug text-[#6b5f54]">{status}</p>
      </section>
    );
  }

  const isConnected = building ? connectedIds.has(building.id) : true;

  const spec = getBuildingSpec(building.kind);
  const level = building.floors >= 2 ? 2 : 1;
  let status = spec.label;
  let tip: string | null = null;
  if (building.kind === "cottage") {
    const cap = getCottageCapacity(world, building);
    const floorBonus = building.floors >= 2 ? 1 : 0;
    const pine = cap > spec.baseVillagerCap + floorBonus;
    status = pine
      ? `${villagerLabel(cap)} · +1 Pine Grove`
      : `${villagerLabel(cap)} · Plant Pines next door for +1`;
    tip = isConnected
      ? "Connected to Hearth · Earns Dawn coins"
      : "Unconnected · Link a Cobble Path to Hearth for Dawn coins";
  } else if (building.kind === "market") {
    const pins = Math.max(0, Math.floor(simState.demands[building.id]?.pins ?? 0));
    status = plazaActive
      ? `${pins}/6 waiting · +1 Plaza active`
      : `${pins}/6 waiting · Connect 3 roads for +1 Plaza`;
    tip = isConnected
      ? "Connected to Hearth · Earns Dawn coins"
      : "Unconnected · Link a Cobble Path to Hearth for Dawn coins";
  } else if (building.kind === "mill") {
    const bonus = building.floors >= 2 ? 50 : 35;
    status = `Speeds nearby villagers +${bonus}% · Reloads Watchtowers`;
    tip = isConnected
      ? "Connected to Hearth · Earns Dawn coins"
      : "Unconnected · Link a Cobble Path to Hearth for Dawn coins";
  } else if (building.kind === "tower") {
    const ammo = simState.combat.towerAmmo[building.id] ?? 0;
    const cap = getBuildingCombatLimits(building).ammoCap;
    status = `${ammo}/${cap} Lantern-Bolts`;
    tip = isConnected
      ? "Connected · Reloaded by Cottages & Windmills during Dusk"
      : "Unconnected · Link a Cobble Path so Wardens can reload it";
  }

  const canUpgrade = coins >= spec.upgradeCost;
  const levelTwoPerk =
    building.kind === "market"
      ? "+2 Dawn Coins"
      : building.kind === "tower"
        ? "+2 Ammo · +2 HP"
        : building.kind === "mill"
          ? "wider aura · +50% speed"
          : "+1 villager";

  return (
    <section
      className={cn(GLASS, "pointer-events-auto w-full rounded-2xl px-3 py-2.5")}
      aria-label={`${spec.label}, level ${level}`}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="h-2.5 w-2.5 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgba(60,52,44,0.16)]"
          style={{ backgroundColor: VILLAGE_COLOR_SPECS[building.color].roofHex }}
        />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[#3c342c]">
          {spec.label}
        </h2>
        <span className="inline-flex h-6 items-center rounded-full bg-white/70 px-2 text-[10px] font-bold text-[#8a5a22]">
          Lv {level}
        </span>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className={cn(
            "inline-flex h-11 w-11 items-center justify-center rounded-full text-[#6f6458] hover:bg-white/70",
            FOCUS
          )}
        >
          <X aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>
      <p className="mt-1 text-[11px] font-medium leading-snug text-[#6b5f54]">{status}</p>
      {tip ? (
        <p className="mt-0.5 text-[11px] leading-snug text-[#8a6a4a]">{tip}</p>
      ) : null}
      {building.floors < 2 ? (
        <button
          type="button"
          disabled={!canUpgrade}
          onClick={onUpgrade}
          aria-label={`Upgrade to level 2, ${levelTwoPerk}, ${spec.upgradeCost} Coins`}
          className={cn(
            "mt-2 inline-flex min-h-11 w-full flex-col items-center justify-center rounded-full bg-[#c65d42] px-3 py-1.5 text-xs font-semibold leading-tight text-white disabled:opacity-40",
            FOCUS
          )}
        >
          <span>Upgrade Lv2 · {spec.upgradeCost} Coins</span>
          <span className="text-[10px] font-medium text-white/90">{levelTwoPerk}</span>
        </button>
      ) : (
        <span className="mt-2 inline-flex h-7 items-center rounded-full bg-white/55 px-2.5 text-[10px] font-semibold text-[#7a6e62]">
          Lv2 · {levelTwoPerk}
        </span>
      )}
    </section>
  );
}
