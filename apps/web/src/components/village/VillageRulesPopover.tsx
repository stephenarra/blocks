import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { FOCUS, segmentClass } from "@/components/village/hudTheme";

const RULES: { title: string; body: ReactNode }[] = [
  {
    title: "Coins & Markets",
    body: (
      <>
        Cottages carry Coins to any Market/Mill (<strong className="font-semibold text-[#8a5a22]">+1</strong> base, <strong className="font-semibold text-[#8a5a22]">+1</strong> color match, <strong className="font-semibold text-[#8a5a22]">+1</strong> 3-way Plaza).
      </>
    ),
  },
  {
    title: "Always-Full Hand",
    body: (
      <>
        Spend Coins to play cards (<strong className="font-semibold text-[#8a5a22]">1–6 Coins</strong>). Each played card deals a fresh one right away.
      </>
    ),
  },
  {
    title: "Tap to Upgrade",
    body: (
      <>
        Tap any building (with no card selected) to inspect it or upgrade to <strong className="font-semibold text-[#8a5a22]">Lv2</strong> for Coins.
      </>
    ),
  },
  {
    title: "Pines, Windmills & Towers",
    body: (
      <>
        Pines add <strong className="font-semibold text-[#8a5a22]">+1</strong> Cottage villager; Windmills boost speed and send <strong className="font-semibold text-[#8a5a22]">Lantern-Bolt</strong> runners to load Watchtowers.
      </>
    ),
  },
  {
    title: "Day & Dusk",
    body: (
      <>
        45s Day + 15s Dusk (or ring the Bell early). Shoreline <strong className="font-semibold text-[#8a5a22]">Threat Buoys</strong> mark where <strong className="font-semibold text-[#8a5a22]">Dusk Raiders</strong> land. Hold <strong className="font-semibold text-[#8a5a22]">Village Hearts (3)</strong>. Dawn grants <strong className="font-semibold text-[#8a5a22]">+3 Coins</strong>, <strong className="font-semibold text-[#8a5a22]">+1</strong> free Cycle, Gate/Tower bonuses, and a choice of <strong className="font-semibold text-[#8a5a22]">Dawn Boons</strong>.
      </>
    ),
  },
];

export function VillageRulesPopover() {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesPos, setRulesPos] = useState({ top: 0, left: 0, width: 320 });
  const rulesButtonRef = useRef<HTMLButtonElement>(null);
  const rulesRef = useRef<HTMLDivElement>(null);

  const placeRules = useCallback(() => {
    const rect = rulesButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(336, Math.max(220, window.innerWidth - 24));
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    setRulesPos({ top: rect.bottom + 8, left, width });
  }, []);

  useEffect(() => {
    if (!rulesOpen) return;
    placeRules();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRulesOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rulesButtonRef.current?.contains(target)) return;
      if (rulesRef.current?.contains(target)) return;
      setRulesOpen(false);
    };
    window.addEventListener("resize", placeRules);
    window.addEventListener("scroll", placeRules, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("resize", placeRules);
      window.removeEventListener("scroll", placeRules, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [placeRules, rulesOpen]);

  const rulesMenu =
    rulesOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={rulesRef}
            id="village-rules"
            role="dialog"
            aria-modal="false"
            aria-labelledby="village-rules-title"
            style={{ top: rulesPos.top, left: rulesPos.left, width: rulesPos.width }}
            className="fixed z-50 max-h-[70dvh] overflow-y-auto rounded-2xl border border-white/70 bg-[rgba(255,248,238,0.96)] p-3 shadow-[0_16px_40px_rgba(72,52,32,0.16)] backdrop-blur-xl"
          >
            <h2 id="village-rules-title" className="sr-only">
              Village rules
            </h2>
            <ol className="flex flex-col gap-2.5">
              {RULES.map((rule, index) => (
                <li key={rule.title} className="flex gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#f4e4c4] text-[10px] font-bold text-[#8a5a22]">
                    {index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-semibold leading-tight text-[#3c342c]">
                      {rule.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-[#6b5f54]">
                      {rule.body}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={rulesButtonRef}
        type="button"
        aria-label="How to play"
        aria-expanded={rulesOpen}
        aria-haspopup="dialog"
        aria-controls="village-rules"
        onClick={() => {
          if (rulesOpen) {
            setRulesOpen(false);
            return;
          }
          placeRules();
          setRulesOpen(true);
        }}
        className={cn(segmentClass(rulesOpen), "w-11 px-0")}
      >
        <HelpCircle aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />
      </button>
      {rulesMenu}
    </>
  );
}
