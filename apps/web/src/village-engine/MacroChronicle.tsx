import type { villageMacro } from "@blocks/core";

export type MacroStepSummary = villageMacro.MacroStepSummary;

export interface MacroChronicleProps {
  summary: villageMacro.MacroStepSummary | null;
  className?: string;
}

const SEASON_LABELS: Record<villageMacro.MacroSeason, string> = {
  spring: "Spring",
  summer: "Summer",
  autumn: "Autumn",
  winter: "Winter",
};

const SEASON_STYLES: Record<villageMacro.MacroSeason, string> = {
  spring: "border-emerald-300/70 bg-emerald-100/70 text-emerald-900",
  summer: "border-amber-300/70 bg-amber-100/75 text-amber-900",
  autumn: "border-orange-300/70 bg-orange-100/75 text-orange-900",
  winter: "border-sky-300/70 bg-sky-100/75 text-sky-900",
};

const EVENT_LABELS: Record<Exclude<villageMacro.MacroEventKind, "calm">, string> = {
  pale_mist: "Pale Mist",
  trade_boat: "Trade Boat",
  lantern_feast: "Lantern Feast",
};

const EVENT_STYLES: Record<Exclude<villageMacro.MacroEventKind, "calm">, string> = {
  pale_mist: "border-slate-300/80 bg-slate-200/75 text-slate-800",
  trade_boat: "border-cyan-300/70 bg-cyan-100/75 text-cyan-900",
  lantern_feast: "border-rose-300/70 bg-rose-100/75 text-rose-900",
};

const PROJECT_LABELS: Record<villageMacro.MacroEraProjectKind, string> = {
  beacon: "Cliff Beacon",
  pavilion: "Market Pavilion",
  observatory: "Observatory",
  shrine: "Garden Shrine",
};

export function MacroChronicleDetails({
  summary,
  showSeasonAndPop = false,
}: {
  summary: villageMacro.MacroStepSummary;
  showSeasonAndPop?: boolean;
}) {
  const season = summary.season;
  const activeEvent = summary.activeEvent;
  const prosperity = Math.floor(summary.ledger.prosperity);
  const showBadges = showSeasonAndPop || activeEvent !== "calm";

  return (
    <div className="mt-2 border-t border-amber-900/10 pt-2 text-slate-800">
      {showBadges && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {showSeasonAndPop && (
            <span className="inline-flex items-center rounded-full border border-amber-900/20 bg-amber-900/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-950">
              Era {summary.era}
            </span>
          )}
          {showSeasonAndPop && (
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${SEASON_STYLES[season]}`}
            >
              {SEASON_LABELS[season]}
            </span>
          )}
          {activeEvent !== "calm" && (
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${EVENT_STYLES[activeEvent]}`}
            >
              {EVENT_LABELS[activeEvent]}
            </span>
          )}
        </div>
      )}

      <dl
        className={`grid ${showSeasonAndPop ? "grid-cols-3" : "grid-cols-2"} gap-1.5 text-center`}
      >
        {showSeasonAndPop && (
          <div>
            <dt className="text-[9px] font-medium uppercase tracking-wider text-amber-900/60">
              Pop
            </dt>
            <dd className="text-xs font-semibold tabular-nums text-slate-900">
              {summary.residentCount}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-[9px] font-medium uppercase tracking-wider text-amber-900/60">
            Buildings
          </dt>
          <dd className="text-xs font-semibold tabular-nums text-slate-900">
            {summary.buildingCount}
          </dd>
        </div>
        <div>
          <dt className="text-[9px] font-medium uppercase tracking-wider text-amber-900/60">
            Prosperity
          </dt>
          <dd className="text-xs font-semibold tabular-nums text-slate-900">{prosperity}</dd>
        </div>
      </dl>

      {summary.activeProject && (
        <div className="mt-2 border-t border-amber-900/10 pt-2">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold text-amber-950/90">
              {PROJECT_LABELS[summary.activeProject.kind]}
            </span>
            <span className="tabular-nums text-amber-900/70">
              {summary.activeProject.stage >= 3
                ? "Complete"
                : `Stage ${summary.activeProject.stage + 1}/4`}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-amber-900/10">
            <div
              className="h-full rounded-full bg-amber-500/80 transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.round(summary.activeProject.progress * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {summary.districts.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1 border-t border-amber-900/10 pt-2">
          {summary.districts.map((district) => (
            <span
              key={district.id}
              className="inline-flex items-center rounded-md border border-amber-900/15 bg-amber-50/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-950/85"
            >
              {district.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function MacroChronicle({ summary, className = "" }: MacroChronicleProps) {
  if (!summary) {
    return null;
  }

  return (
    <aside
      aria-label="Village chronicle"
      className={`pointer-events-none w-[256px] rounded-xl border border-amber-900/15 bg-[#fbf4e4]/85 px-3 py-2.5 text-slate-800 shadow-[0_8px_24px_-12px_rgba(78,52,24,0.35)] backdrop-blur-sm ${className}`.trim()}
    >
      <MacroChronicleDetails summary={summary} showSeasonAndPop />
    </aside>
  );
}
