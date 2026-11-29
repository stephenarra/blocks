import { useEffect, useState } from "react";
import { Flame, Play, RotateCcw, Shuffle } from "lucide-react";
import { listStampDefinitions } from "@blocks/core";
import { cn } from "@/lib/utils";
import {
  useActions,
  useLocalState,
  useVisibleParts,
} from "@/stores/editor/useStore";

const PARTY_PROMPTS = [
  "Build a Turbo Race Car",
  "Build a Moon Rocket",
  "Build a Giant Battle Mech",
  "Build a Monster Truck",
  "Build a Cozy Treehouse",
  "Build a Jetpack Robot",
  "Build a Pirate Ship",
  "Build a Flying Saucer",
] as const;

const ROUND_SECONDS = 60;
const CHASSIS = listStampDefinitions("chassis");

/**
 * Floating Party Rush HUD banner: creative build prompt + 60-second sprint timer
 * + 1-tap Starter Chassis quick-start bar when the canvas is empty.
 */
export const PartyRushBanner = () => {
  const { playMode } = useLocalState();
  const { placeStamp, focusCamera, togglePlayMode } = useActions();
  const visibleParts = useVisibleParts();
  const [promptIdx, setPromptIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);

  useEffect(() => {
    if (playMode || secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playMode, secondsLeft]);

  if (playMode) return null;

  const isLow = secondsLeft > 0 && secondsLeft <= 15;
  const isCritical = secondsLeft > 0 && secondsLeft <= 5;
  const isDone = secondsLeft === 0;

  const nextPrompt = () => {
    setPromptIdx((prev) => (prev + 1) % PARTY_PROMPTS.length);
    setSecondsLeft(ROUND_SECONDS);
  };

  return (
    <div
      data-testid="party-rush-banner"
      className="pointer-events-none absolute left-1/2 top-3 z-20 flex -translate-x-1/2 flex-col items-center gap-2"
    >
      {/* Prompt + Countdown Pill */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-orange-200/90 bg-white/95 px-3 py-1.5 shadow-lg backdrop-blur-md">
        <Flame className="h-4 w-4 shrink-0 text-orange-500" />
        <span className="text-xs font-bold text-gray-800 sm:text-sm">
          {PARTY_PROMPTS[promptIdx]}
        </span>

        <div className="h-4 w-px bg-gray-200" />

        {isDone ? (
          <button
            type="button"
            onClick={togglePlayMode}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-600 active:scale-95"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Time&apos;s Up · Play!</span>
          </button>
        ) : (
          <span
            className={cn(
              "min-w-[38px] rounded-full px-2 py-0.5 text-center font-mono text-xs font-bold tabular-nums",
              isCritical
                ? "animate-pulse bg-rose-500 text-white"
                : isLow
                  ? "bg-amber-100 text-amber-800"
                  : "bg-gray-100 text-gray-700"
            )}
          >
            {secondsLeft}s
          </span>
        )}

        <button
          type="button"
          onClick={nextPrompt}
          title="New prompt & reset timer"
          aria-label="New prompt"
          className="flex h-6 w-6 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-800"
        >
          <Shuffle className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setSecondsLeft(ROUND_SECONDS)}
          title="Restart 60s timer"
          aria-label="Restart timer"
          className="flex h-6 w-6 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Quick-Start Starter Chassis Strip (shown when canvas is empty) */}
      {visibleParts.length === 0 && (
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-indigo-200/80 bg-white/90 px-2.5 py-1 shadow-md backdrop-blur-md">
          <span className="text-[11px] font-semibold text-indigo-600">
            Quick Start:
          </span>
          {CHASSIS.map((chassis) => (
            <button
              key={chassis.id}
              type="button"
              onClick={() => {
                placeStamp([0, 0, 0], chassis.id);
                focusCamera([0, 1, 0]);
              }}
              className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 active:scale-95"
            >
              {chassis.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
