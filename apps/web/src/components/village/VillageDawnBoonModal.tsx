import { Coins, Hammer, Shield, Zap, type LucideIcon } from "lucide-react";
import type { VillageDawnBoon, VillageDawnBoonId } from "@blocks/core";
import { cn } from "@/lib/utils";
import { FOCUS, GLASS } from "@/components/village/hudTheme";

const BOON_ICONS: Record<VillageDawnBoonId, LucideIcon> = {
  fortify_heal: Shield,
  coin_chest: Coins,
  watch_supply: Zap,
  master_builder: Hammer,
};

export function VillageDawnBoonModal({
  choices,
  cycleCount,
  onPickBoon,
}: {
  choices: [VillageDawnBoon, VillageDawnBoon];
  cycleCount: number;
  onPickBoon: (boonId: VillageDawnBoonId) => void;
}) {
  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[rgba(42,32,28,0.32)] p-4 backdrop-blur-[3px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="dawn-boon-title"
        className={cn(GLASS, "w-[min(28rem,calc(100vw-2rem))] rounded-3xl p-4")}
      >
        <h2 id="dawn-boon-title" className="text-center text-base font-semibold tracking-tight">
          Dawn {cycleCount} · Choose a Blessing
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {choices.map((boon) => {
            const Icon = BOON_ICONS[boon.id];
            return (
              <button
                key={boon.id}
                type="button"
                onClick={() => onPickBoon(boon.id)}
                className={cn(
                  "flex min-h-[9.5rem] flex-col items-start gap-2 rounded-2xl border border-white/80 bg-white/75 p-3 text-left shadow-[0_10px_22px_rgba(72,52,32,0.08)] transition-transform hover:-translate-y-0.5 hover:bg-white active:translate-y-0",
                  FOCUS
                )}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f4e4c4] text-[#c65d42]">
                  <Icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
                </span>
                <span className="text-sm font-semibold leading-tight text-[#3c342c]">
                  {boon.label}
                </span>
                <span className="text-xs leading-snug text-[#6b5f54]">{boon.description}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
