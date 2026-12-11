import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  Calendar,
  Check,
  Copy,
  Gauge,
  GitFork,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Swords,
  Trophy,
} from "lucide-react";
import {
  generateDailyGauntlet,
  getDailyDateKey,
  type DailyGauntletChallenge,
} from "@blocks/core";
import GauntletCanvas from "@/components/gauntlet/GauntletCanvas";
import type {
  GauntletFighterInput,
  GauntletSimSnapshot,
} from "@/simulation/gauntletSim";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";

export interface BattlePostcardProps {
  dateKey?: string;
  challenger: GauntletFighterInput & {
    modelId?: string;
    authorName?: string | null;
  };
  opponent: GauntletFighterInput & {
    modelId?: string;
    authorName?: string | null;
  };
}

/**
 * Interactive Playable Battle Postcard (`/m/[id]/vs/[otherId]`).
 *
 * Replays the 12-second simultaneous Rapier WASM duel in orbitable 3D with:
 * - Play / Pause, Slow-Mo (0.35x), and Replay controls
 * - Live VS scoreboard & winner banner
 * - 1-click "Remix Loser to Beat This" (forks losing model or jumps into Gauntlet with opponent locked in)
 */
export default function BattlePostcard({
  dateKey,
  challenger,
  opponent,
}: BattlePostcardProps) {
  const router = useRouter();
  const { data: session } = useSession();

  const resolvedDateKey =
    dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      ? dateKey
      : getDailyDateKey();

  const challenge: DailyGauntletChallenge = useMemo(
    () => generateDailyGauntlet(resolvedDateKey),
    [resolvedDateKey]
  );

  const [running, setRunning] = useState(true);
  const [slowMo, setSlowMo] = useState(false);
  const [runNonce, setRunNonce] = useState(1);
  const [snapshot, setSnapshot] = useState<GauntletSimSnapshot | null>(null);
  const [copied, setCopied] = useState(false);

  const forkMutation = api.model.fork.useMutation({
    onSuccess: (remixed) => {
      void router.push(`/m/${remixed.id}/edit`);
    },
  });

  const handleReplay = useCallback(() => {
    setSnapshot(null);
    setRunNonce((n) => n + 1);
    setRunning(true);
  }, []);

  const handleCopyLink = useCallback(() => {
    if (typeof window === "undefined") return;
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);

  const loser = useMemo(() => {
    if (snapshot?.status === "challenger_win") {
      return { fighter: opponent, winner: challenger };
    }
    return { fighter: challenger, winner: opponent };
  }, [snapshot?.status, challenger, opponent]);

  const handleRemixToBeat = useCallback(() => {
    // If the losing contraption is a real saved model and user is signed in, fork it directly
    if (loser.fighter.modelId) {
      if (!session?.user) {
        void signInApp({ callbackUrl: router.asPath });
        return;
      }
      forkMutation.mutate({ id: loser.fighter.modelId });
      return;
    }
    // Otherwise launch Daily Gauntlet with the exact same opponent & daily seed locked in!
    void router.push(
      `/gauntlet?date=${challenge.dateKey}&challenger=${encodeURIComponent(
        loser.fighter.id
      )}&opponent=${encodeURIComponent(loser.winner.id)}`
    );
  }, [loser, session?.user, router, forkMutation, challenge.dateKey]);

  const timeLeft = Math.max(
    0,
    challenge.durationSec - (snapshot?.elapsed ?? 0)
  );

  return (
    <div className="relative flex h-[calc(100dvh-56px)] w-full flex-col overflow-hidden bg-slate-950 text-white">
      {/* 3D Orbitable Replay Stage */}
      <div className="relative flex-1">
        <GauntletCanvas
          challenge={challenge}
          challenger={challenger}
          opponent={opponent}
          running={running}
          slowMo={slowMo}
          runNonce={runNonce}
          onSnapshot={setSnapshot}
        />

        {/* Top Battle Postcard Header */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-3 p-4 sm:p-6">
          <div className="pointer-events-auto rounded-2xl border border-white/15 bg-slate-900/85 px-4 py-3 shadow-xl backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-300">
                <Swords className="h-3 w-3" />
                Playable Battle Postcard
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-slate-300">
                <Calendar className="h-3 w-3" />
                {challenge.dateKey}
              </span>
            </div>
            <h1 className="mt-1 text-lg font-black tracking-tight text-white sm:text-xl">
              <span className="text-sky-300">{challenger.name}</span>{" "}
              <span className="text-slate-400">vs</span>{" "}
              <span className="text-rose-300">{opponent.name}</span>
            </h1>
            <p className="text-xs text-slate-300">
              {challenge.title} · {challenge.subtitle}
            </p>
          </div>

          {/* Scoreboard & Share */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-3 rounded-2xl border border-white/15 bg-slate-900/85 px-4 py-2 shadow-xl backdrop-blur-md">
              <span className="font-mono text-base font-black text-sky-300">
                {snapshot?.challengerScore ?? 0}
              </span>
              <span className="rounded-lg bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                {timeLeft.toFixed(1)}s
              </span>
              <span className="font-mono text-base font-black text-rose-300">
                {snapshot?.opponentScore ?? 0}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/85 px-3.5 py-2.5 text-xs font-bold text-white backdrop-blur-md transition hover:bg-slate-800"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Share Replay</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Winner Banner */}
        {snapshot && snapshot.status !== "fighting" && (
          <div className="pointer-events-auto absolute left-1/2 top-28 z-20 w-[92%] max-w-md -translate-x-1/2 rounded-2xl border border-white/20 bg-slate-900/95 p-4 text-center shadow-2xl backdrop-blur-md">
            <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-amber-300">
              <Trophy className="h-3.5 w-3.5" />
              {snapshot.status === "challenger_win"
                ? `${challenger.name} Wins!`
                : snapshot.status === "opponent_win"
                  ? `${opponent.name} Wins!`
                  : "Draw!"}
            </div>
            <p className="mt-1 text-sm font-semibold text-white">
              {snapshot.reason}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleRemixToBeat}
                disabled={forkMutation.isLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:bg-slate-200 disabled:opacity-60"
              >
                {forkMutation.isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitFork className="h-3.5 w-3.5" />
                )}
                <span>Remix to Beat This</span>
              </button>
              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Replay & Remix Controls */}
        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-slate-900/90 p-2 shadow-2xl backdrop-blur-md">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
            >
              {running ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Replay</span>
            </button>

            <button
              type="button"
              onClick={() => setSlowMo((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                slowMo
                  ? "bg-amber-500 text-slate-950"
                  : "border border-white/15 bg-slate-800 text-white hover:bg-slate-700"
              }`}
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>{slowMo ? "0.35× Slow-Mo" : "Slow-Mo"}</span>
            </button>

            <button
              type="button"
              onClick={handleRemixToBeat}
              disabled={forkMutation.isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:bg-slate-200 disabled:opacity-60"
            >
              <GitFork className="h-3.5 w-3.5" />
              <span>Remix to Beat This</span>
            </button>

            <Link
              href={`/gauntlet?date=${challenge.dateKey}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/20 px-3.5 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/30"
            >
              <Swords className="h-3.5 w-3.5" />
              <span>Daily Gauntlet</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
