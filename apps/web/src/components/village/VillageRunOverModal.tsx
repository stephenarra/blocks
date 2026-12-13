import { cn } from "@/lib/utils";
import { FOCUS, GLASS } from "@/components/village/hudTheme";

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-white/75 px-2 py-3 text-center">
      <p className="text-lg font-semibold tabular-nums leading-none text-[#3c342c]">{value}</p>
      <p className="mt-1.5 text-[11px] font-semibold leading-tight text-[#6b5f54]">{label}</p>
    </div>
  );
}

export function VillageRunOverModal({
  dawnsSurvived,
  raidersRepelled,
  peakVillagers,
  dawnIncome = 0,
  victory = false,
  onRestartRun,
  onSwitchToSandbox,
  onContinueEndless,
}: {
  dawnsSurvived: number;
  raidersRepelled: number;
  peakVillagers: number;
  dawnIncome?: number;
  victory?: boolean;
  onRestartRun: () => void;
  onSwitchToSandbox?: () => void;
  onContinueEndless?: () => void;
}) {
  const titleId = victory ? "solstice-victory-title" : "run-over-title";

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[rgba(42,32,28,0.38)] p-4 backdrop-blur-[3px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(GLASS, "w-[min(24rem,calc(100vw-2rem))] rounded-3xl p-4")}
      >
        <h2 id={titleId} className="text-center text-base font-semibold tracking-tight">
          {victory ? "Solstice Victory" : "The Village Fell"}
        </h2>
        {victory ? (
          <p className="mt-1 text-center text-xs font-medium text-[#8a5a22]">
            Day {dawnsSurvived} held. The meadow stays open.
          </p>
        ) : null}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {victory ? (
            <>
              <StatTile label="Days Survived" value={dawnsSurvived} />
              <StatTile label="Threats Turned Back" value={raidersRepelled} />
              <StatTile label="Dawn Income" value={dawnIncome} />
            </>
          ) : (
            <>
              <StatTile label="Dawns Survived" value={dawnsSurvived} />
              <StatTile label="Raiders Repelled" value={raidersRepelled} />
              <StatTile label="Peak Villagers" value={peakVillagers} />
            </>
          )}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          {victory ? (
            <button
              type="button"
              onClick={onContinueEndless}
              className={cn(
                "h-11 rounded-full bg-[#e0a14a] text-sm font-semibold text-[#3c342c] shadow-[0_8px_18px_rgba(224,161,74,0.35)]",
                FOCUS
              )}
            >
              Keep Building (Endless)
            </button>
          ) : (
            <button
              type="button"
              onClick={onRestartRun}
              className={cn(
                "h-11 rounded-full bg-[#c65d42] text-sm font-semibold text-white shadow-[0_8px_18px_rgba(198,93,66,0.28)]",
                FOCUS
              )}
            >
              Play Again
            </button>
          )}
          {victory ? (
            <button
              type="button"
              onClick={onRestartRun}
              className={cn(
                "h-11 rounded-full bg-white/80 text-sm font-semibold text-[#3c342c]",
                FOCUS
              )}
            >
              New Village
            </button>
          ) : onSwitchToSandbox ? (
            <button
              type="button"
              onClick={onSwitchToSandbox}
              className={cn(
                "h-11 rounded-full bg-white/80 text-sm font-semibold text-[#3c342c]",
                FOCUS
              )}
            >
              Continue in Sandbox
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
