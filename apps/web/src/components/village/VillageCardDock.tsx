import { useEffect, useState } from "react";
import { Redo2, RefreshCw, Undo2 } from "lucide-react";
import {
  canAffordCard,
  EMPTY_HAND_REFILL_SEC,
  getPlayKitCost,
  PAID_CYCLE_COST,
  VILLAGE_CARD_DEFS,
  VILLAGE_COLOR_SPECS,
  type VillageCard,
  type VillageCardKind,
  type VillageDeckState,
} from "@blocks/core";
import { cn } from "@/lib/utils";
import { CARD_ICONS, FOCUS, GLASS, segmentClass } from "@/components/village/hudTheme";

const CARD_EFFECT: Record<VillageCardKind, string> = {
  cobble_road: "Draw roads",
  stone_bridge: "Span water",
  cottage: "New home",
  market: "Trade hub",
  windmill: "Speed aura",
  stone_wall: "Fortify",
  watchtower: "Dusk beacon",
  pine_grove: "Boost homes",
  terrace_hill: "Raise land",
};

export function ChargePips({ charges, max }: { charges: number; max: number }) {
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

export function FlowHandDock({
  deckState,
  playKitCards,
  selectedCardId,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectCard,
  onCycleCard,
}: {
  deckState: VillageDeckState;
  playKitCards?: VillageCard[];
  selectedCardId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectCard: (cardId: string | null) => void;
  onCycleCard: (cardId: string) => void;
}) {
  const [coinHint, setCoinHint] = useState<{ cost: number; token: number } | null>(null);
  const usingKit = Boolean(playKitCards && playKitCards.length > 0);
  const visibleCards = usingKit ? playKitCards! : deckState.hand;
  const freeCycle = deckState.cyclesRemaining > 0;
  const cycleTitle = freeCycle
    ? `Cycle card (${deckState.cyclesRemaining} left)`
    : "Cycle for 2 Coins";
  const cycleDisabled = !freeCycle && deckState.coins < PAID_CYCLE_COST;
  const refill =
    visibleCards.length === 0
      ? Math.min(1, Math.max(0, deckState.emptyRefillTimer / EMPTY_HAND_REFILL_SEC))
      : 0;
  const nextUnlockHint = usingKit
    ? deckState.cycleCount === 0
      ? "Survive Dawn 1 to unlock Bridge & Market"
      : deckState.cycleCount === 1
        ? "Survive Dawn 2 to unlock Windmill, Pine Grove & Raise Land"
        : null
    : null;

  useEffect(() => {
    if (!coinHint) return;
    const timer = window.setTimeout(() => setCoinHint(null), 2000);
    return () => window.clearTimeout(timer);
  }, [coinHint]);

  return (
    <div className={cn("relative w-full", usingKit ? "max-w-3xl" : "max-w-md")}>
      {coinHint ? (
        <p
          role="status"
          className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#3c342c] px-3 py-1 text-[11px] font-semibold text-[#fff8ee] shadow-[0_8px_20px_rgba(60,52,44,0.28)]"
        >
          Need {coinHint.cost} Coins
        </p>
      ) : nextUnlockHint && !selectedCardId ? (
        <p className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#fffaf0]/90 px-2.5 py-0.5 text-[10px] font-medium text-[#7a6b5c] shadow-[0_4px_12px_rgba(60,52,44,0.1)]">
          {nextUnlockHint}
        </p>
      ) : null}
      <div
        className={cn(
          GLASS,
          "pointer-events-auto flex w-full items-stretch gap-1.5 rounded-[1.35rem] p-1.5"
        )}
      >
        {visibleCards.length === 0 ? (
          <div className="flex min-h-[4.25rem] min-w-0 flex-1 flex-col justify-center px-3">
            <p className="text-center text-xs font-medium text-[#7a6e62]">Dealing next card…</p>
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
            aria-label={usingKit ? "Village build kit" : "Card hand"}
            className="flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto"
          >
            {visibleCards.map((card) => {
              const def = VILLAGE_CARD_DEFS[card.kind];
              const cost = usingKit ? getPlayKitCost(card.kind) : def.cost;
              const Icon = CARD_ICONS[card.kind];
              const isSelected = card.id === selectedCardId;
              const paid = !usingKit && card.charges < card.maxCharges;
              const affordable = usingKit
                ? deckState.coins >= cost
                : canAffordCard(deckState, card);
              const swatch = card.color ? VILLAGE_COLOR_SPECS[card.color].roofHex : null;
              return (
                <div
                  key={card.id}
                  className={cn(
                    "relative min-w-[5rem] flex-1",
                    isSelected && "z-10 -translate-y-1",
                    !affordable && "opacity-60"
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    title={isSelected ? "Tap again to cancel" : def.label}
                    aria-label={
                      isSelected
                        ? `${def.label}, selected, tap again to cancel`
                        : paid
                          ? `${def.label}, paid${
                              card.maxCharges > 1
                                ? `, ${card.charges} of ${card.maxCharges}`
                                : ""
                            }`
                          : `${def.label}, ${cost} Coins${
                              card.maxCharges > 1
                                ? `, ${card.charges} of ${card.maxCharges}`
                                : ""
                            }`
                    }
                    onClick={() => {
                      if (isSelected) {
                        onSelectCard(null);
                        return;
                      }
                      if (!affordable) {
                        setCoinHint({ cost, token: Date.now() });
                        return;
                      }
                      onSelectCard(card.id);
                    }}
                    className={cn(
                      "flex h-full min-h-[4.25rem] w-full flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-center transition-colors",
                      FOCUS,
                      isSelected
                        ? "bg-[#fff6e8] text-[#3c342c] shadow-[0_10px_22px_rgba(198,93,66,0.16)] ring-2 ring-[#c65d42]"
                        : "bg-white/40 text-[#4d433a] hover:bg-white/70"
                    )}
                  >
                    <Icon aria-hidden className="h-4 w-4" strokeWidth={1.75} />
                    {swatch ? (
                      <span
                        aria-hidden
                        className="h-1.5 w-4 rounded-full shadow-[inset_0_0_0_1px_rgba(60,52,44,0.16)]"
                        style={{ backgroundColor: swatch }}
                      />
                    ) : null}
                    <span className="line-clamp-1 w-full text-[11px] font-semibold leading-tight">
                      {def.label}
                    </span>
                    {card.maxCharges > 1 ? (
                      <ChargePips charges={card.charges} max={card.maxCharges} />
                    ) : null}
                    <span
                      className={cn(
                        "line-clamp-1 w-full text-[9px] font-semibold leading-none",
                        isSelected ? "text-[#c65d42]" : "text-[#8a7b6e]"
                      )}
                    >
                      {isSelected ? "Tap to cancel" : CARD_EFFECT[card.kind]}
                    </span>
                  </button>
                  <span
                    className={cn(
                      "pointer-events-none absolute left-1 top-1 z-20 rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none",
                      paid
                        ? "bg-[#e5f4ea] text-[#1f7a45]"
                        : affordable
                          ? "bg-[#f8e3a4] text-[#8a5a22]"
                          : "bg-[#efe4e1] text-[#a15a52]"
                    )}
                  >
                    {paid ? "Paid" : cost}
                  </span>
                  {!usingKit && isSelected ? (
                    <button
                      type="button"
                      aria-label={cycleTitle}
                      title={cycleTitle}
                      disabled={cycleDisabled}
                      onClick={() => onCycleCard(card.id)}
                      className={cn(
                        "absolute right-1 top-1 z-20 flex h-6 items-center gap-0.5 rounded-full bg-white px-1.5 shadow-[0_4px_10px_rgba(72,52,32,0.16)] disabled:opacity-40",
                        freeCycle ? "text-[#c65d42]" : "text-[#8a5a22]",
                        FOCUS
                      )}
                    >
                      <RefreshCw aria-hidden className="h-3 w-3" strokeWidth={1.75} />
                      <span className="text-[10px] font-bold tabular-nums leading-none">
                        {freeCycle ? deckState.cyclesRemaining : PAID_CYCLE_COST}
                      </span>
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        <div className="flex shrink-0 items-center">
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
    </div>
  );
}
