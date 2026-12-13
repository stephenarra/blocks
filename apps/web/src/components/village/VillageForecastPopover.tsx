import type { RefObject } from "react";
import { Bell, Compass, MapPin, X } from "lucide-react";
import {
  getDawnCoinBreakdown,
  getThreatKindHint,
  getThreatKindLabel,
  type PastoralThreatKind,
  type VillageSimState,
  type VillageThreatBuoy,
  type VillageWorld,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/village/hudTheme";

interface ThreatDetail {
  swatch: string;
  badgeBg: string;
  badgeText: string;
  behavior: string;
  counter: string;
}

const THREAT_DETAILS: Record<PastoralThreatKind, ThreatDetail> = {
  mist: {
    swatch: "bg-[#6d74a8]",
    badgeBg: "bg-[#e8e9f6]",
    badgeText: "text-[#3f4470]",
    behavior:
      "Drifts along roads and low ground toward cottages to chill their hearths.",
    counter:
      "Funnel with Stone Walls & Gates, and guard crossings with road-supplied Watchtowers.",
  },
  crows: {
    swatch: "bg-[#4a4358]",
    badgeBg: "bg-[#ece6f2]",
    badgeText: "text-[#423854]",
    behavior:
      "Fast ink-crow flocks that fly straight over walls and water toward Windmills and Markets.",
    counter:
      "Place Watchtowers near Windmills & Markets, or on hilltops for +1.25 sightline range.",
  },
  bramble: {
    swatch: "bg-[#6d7d47]",
    badgeBg: "bg-[#eaf0df]",
    badgeText: "text-[#46542a]",
    behavior:
      "Slow, thorny briar-tumbles with extra health that press hard against chokepoints.",
    counter:
      "Stall them at Stone Walls or Gates while overlapping Watchtowers clear them back.",
  },
  surge: {
    swatch: "bg-[#4d88b5]",
    badgeBg: "bg-[#e2eff7]",
    badgeText: "text-[#2c5c80]",
    behavior:
      "Swollen brook whitecaps rushing along water and crossings toward riverside buildings.",
    counter:
      "Guard river bends and bridgeheads with Watchtowers overlooking the water.",
  },
};

const compassSide = (
  gx: number,
  gz: number,
  width: number,
  height: number
): string => {
  const dx = gx - (width - 1) / 2;
  const dz = gz - (height - 1) / 2;
  if (Math.abs(dx) > Math.abs(dz) * 1.35) {
    return dx < 0 ? "West Shore" : "East Shore";
  }
  if (Math.abs(dz) > Math.abs(dx) * 1.35) {
    return dz < 0 ? "North Rim" : "South Rim";
  }
  const ns = dz < 0 ? "North" : "South";
  const ew = dx < 0 ? "West" : "East";
  return `${ns}-${ew} Rim`;
};

export interface VillageForecastPopoverProps {
  popoverRef: RefObject<HTMLDivElement | null>;
  position: { top: number; left: number };
  world: VillageWorld;
  simState: VillageSimState;
  isDusk: boolean;
  onLocateShore: (gx: number, gz: number) => void;
  onRingDuskBell: () => void;
  onClose: () => void;
}

export function VillageForecastPopover({
  popoverRef,
  position,
  world,
  simState,
  isDusk,
  onLocateShore,
  onRingDuskBell,
  onClose,
}: VillageForecastPopoverProps) {
  const { wave, buoys, breachesThisWave } = simState.combat;
  const dawnIncome = getDawnCoinBreakdown(world, breachesThisWave);

  const groups = new Map<
    PastoralThreatKind,
    { kind: PastoralThreatKind; total: number; buoys: VillageThreatBuoy[] }
  >();
  for (const buoy of buoys) {
    const kind: PastoralThreatKind = buoy.threatKind ?? "mist";
    const remaining = Math.max(0, buoy.raiderCount - buoy.spawnedCount);
    const existing = groups.get(kind);
    if (existing) {
      existing.total += remaining;
      existing.buoys.push(buoy);
    } else {
      groups.set(kind, { kind, total: remaining, buoys: [buoy] });
    }
  }

  const orderedGroups = Array.from(groups.values());
  const totalIncoming = orderedGroups.reduce((sum, g) => sum + g.total, 0);

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={`Wave ${wave} Dusk Forecast`}
      style={{ top: position.top, left: position.left }}
      className="pointer-events-auto fixed z-[1000] w-[320px] max-w-[calc(100vw-24px)] rounded-2xl border border-[#e3d2b3] bg-[#fdf8ed]/95 p-3 text-[#4a4035] shadow-[0_16px_36px_rgba(61,53,80,0.18)] backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2 pb-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#8a6a38]">
            {isDusk ? `Active Dusk · Wave ${wave}` : `Upcoming Dusk · Wave ${wave}`}
          </p>
          <p className="text-xs text-[#6f6357]">
            {totalIncoming > 0
              ? `${totalIncoming} pastoral ${
                  totalIncoming === 1 ? "threat" : "threats"
                } gathering along the rim`
              : "All quiet along the shore for now"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dusk forecast"
          className={cn(
            "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#7a6b5b] hover:bg-[#efe4ce]",
            FOCUS
          )}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {orderedGroups.length > 0 ? (
        <div className="flex flex-col gap-2">
          {orderedGroups.map(({ kind, total, buoys: kindBuoys }) => {
            const detail = THREAT_DETAILS[kind];
            return (
              <div
                key={kind}
                className="rounded-xl border border-[#e9dcc2] bg-white/75 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                      detail.badgeBg,
                      detail.badgeText
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn("h-2 w-2 rounded-full", detail.swatch)}
                    />
                    {getThreatKindLabel(kind)}
                  </span>
                  <span className="text-[10px] font-semibold text-[#7a6b5b] tabular-nums">
                    {total} incoming
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-[#544a3f]">
                  {detail.behavior}
                </p>
                <p className="mt-1 text-[10.5px] leading-snug text-[#7a5b2c]">
                  <span className="font-semibold">Prepare:</span>{" "}
                  {detail.counter}
                </p>
                <p className="sr-only">{getThreatKindHint(kind)}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {kindBuoys.map((buoy) => {
                    const count = Math.max(
                      0,
                      buoy.raiderCount - buoy.spawnedCount
                    );
                    const side = compassSide(
                      buoy.landGx,
                      buoy.landGz,
                      world.width,
                      world.height
                    );
                    return (
                      <button
                        key={buoy.id}
                        type="button"
                        onClick={() => {
                          onLocateShore(buoy.landGx, buoy.landGz);
                          onClose();
                        }}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border border-[#e3d2b3] bg-[#faf2e1] px-2 py-0.5 text-[10px] font-semibold text-[#6d5430] transition hover:bg-[#f3e4c4]",
                          FOCUS
                        )}
                      >
                        <MapPin className="h-2.5 w-2.5" strokeWidth={2} />
                        <span>{side}</span>
                        {count > 0 ? (
                          <span className="text-[#967847] tabular-nums">
                            · {count}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-[#e9dcc2] bg-white/75 p-2.5 text-[11px] text-[#6f6357]">
          <Compass className="h-4 w-4 shrink-0 text-[#8a6a38]" />
          <span>
            Build cottages, roads, and watchtowers at your own pace before
            ringing the Dusk bell.
          </span>
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#e9dcc2] pt-2">
        <div className="text-[10.5px] text-[#6f6357]">
          <span className="font-semibold text-[#7a4b10] tabular-nums">
            +{dawnIncome.total} Coins at Dawn
          </span>
          <span className="block text-[9.5px] text-[#8a7a69]">
            Base +{dawnIncome.baseCoins}
            {dawnIncome.buildingCoins > 0
              ? ` · Homes +${dawnIncome.buildingCoins}`
              : ""}
            {dawnIncome.synergyCoins > 0
              ? ` · Synergies +${dawnIncome.synergyCoins}`
              : ""}
            {dawnIncome.cleanDefenseBonus > 0
              ? ` · Clean +${dawnIncome.cleanDefenseBonus}`
              : ""}
          </span>
          {dawnIncome.unconnectedBuildingCount > 0 ? (
            <span className="mt-0.5 block text-[9.5px] font-medium text-[#a35a2a]">
              {dawnIncome.unconnectedBuildingCount}{" "}
              {dawnIncome.unconnectedBuildingCount === 1
                ? "building needs"
                : "buildings need"}{" "}
              a path to Hearth
            </span>
          ) : null}
        </div>
        {!isDusk ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onRingDuskBell();
            }}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full bg-[#f6da9c] px-2.5 py-1 text-[10.5px] font-semibold text-[#7a4b10] transition hover:bg-[#f2ca78]",
              FOCUS
            )}
          >
            <Bell className="h-3 w-3" strokeWidth={1.9} />
            <span>Ring Dusk</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
