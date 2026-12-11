import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Calendar,
  Check,
  Copy,
  Flame,
  Gauge,
  GitFork,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Swords,
  Trophy,
  Wind,
} from "lucide-react";
import {
  BUILTIN_GAUNTLET_OPPONENTS,
  decodeSceneState,
  dockPolicy,
  extractContraptionAssembly,
  generateDailyGauntlet,
  getDailyDateKey,
  getDailyGauntletBracket,
  getExperienceProfile,
  type GauntletOpponent,
} from "@blocks/core";
import { FloatingDock } from "@/components/layout/FloatingDock";
import { VariantsSheet } from "@/components/layout/VariantsSheet";
import { api } from "@/utils/api";
import type { GauntletFighterInput, GauntletSimSnapshot } from "@/simulation/gauntletSim";
import GauntletCanvas from "./GauntletCanvas";

const GAUNTLET_RECORD_PREFIX = "blocks:gauntlet_record:";
const GAUNTLET_DOCK_POLICY = dockPolicy(getExperienceProfile("gauntlet"));

interface DailyRecord {
  wins: number;
  losses: number;
  streak: number;
}

const ZONE_LABELS: Record<string, string> = {
  wind_tunnel: "Wind Tunnel",
  updraft: "Thermal Updraft",
  ice_patch: "Frost Patch",
  water_plane: "Buoyancy Surge",
  low_gravity: "Low-G Pocket",
};

export default function GauntletWorkspace() {
  const router = useRouter();
  const dateParam =
    typeof router.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(router.query.date)
      ? router.query.date
      : getDailyDateKey();
  const lockedOpponentId =
    typeof router.query.opponent === "string" ? router.query.opponent : undefined;
  const initialChallengerId =
    typeof router.query.challenger === "string" ? router.query.challenger : undefined;

  const challenge = useMemo(() => generateDailyGauntlet(dateParam), [dateParam]);

  const { data: publishedRes } = api.model.getPublished.useQuery({ limit: 8, page: 0 });

  const bracket = useMemo<GauntletOpponent[]>(() => {
    const playerOpponents: GauntletOpponent[] = (publishedRes?.data ?? [])
      .filter((m) => Boolean(m.data))
      .map((m, idx) => {
        const scene = decodeSceneState(m.data);
        const extracted = extractContraptionAssembly(scene, m.name, m.authorId ?? undefined);
        return {
          id: m.id,
          modelId: m.id,
          name: m.name,
          authorName: m.author?.name ?? "Builder",
          rating: 1150 + ((idx * 37) % 220),
          tagline: `${Object.keys(extracted.assembly.parts).length} parts · ${Object.keys(extracted.wires).length} wires`,
          assembly: extracted.assembly,
          wires: extracted.wires,
        };
      });
    return getDailyGauntletBracket(challenge.dateKey, playerOpponents);
  }, [publishedRes?.data, challenge.dateKey]);

  const [challengerId, setChallengerId] = useState<string>(
    initialChallengerId ?? BUILTIN_GAUNTLET_OPPONENTS[0]!.id
  );
  const [opponentId, setOpponentId] = useState<string>(
    lockedOpponentId ?? BUILTIN_GAUNTLET_OPPONENTS[1]!.id
  );
  const [running, setRunning] = useState(false);
  const [slowMo, setSlowMo] = useState(false);
  const [runNonce, setRunNonce] = useState(1);
  const [snapshot, setSnapshot] = useState<GauntletSimSnapshot | null>(null);
  const [record, setRecord] = useState<DailyRecord>({ wins: 0, losses: 0, streak: 0 });
  const [copiedLink, setCopiedLink] = useState(false);
  const [recordedRunNonce, setRecordedRunNonce] = useState<number>(0);

  useEffect(() => {
    if (lockedOpponentId) {
      setOpponentId(lockedOpponentId);
    }
  }, [lockedOpponentId]);

  useEffect(() => {
    if (initialChallengerId) {
      setChallengerId(initialChallengerId);
    }
  }, [initialChallengerId]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${GAUNTLET_RECORD_PREFIX}${challenge.dateKey}`);
      if (raw) {
        setRecord(JSON.parse(raw) as DailyRecord);
      }
    } catch {
      // ignore storage errors
    }
  }, [challenge.dateKey]);

  const challengerObj = useMemo(
    () => bracket.find((b) => b.id === challengerId) ?? BUILTIN_GAUNTLET_OPPONENTS[0]!,
    [bracket, challengerId]
  );

  const opponentObj = useMemo(
    () =>
      bracket.find((b) => b.id === opponentId && b.id !== challengerObj.id) ??
      bracket.find((b) => b.id !== challengerObj.id) ??
      BUILTIN_GAUNTLET_OPPONENTS[1]!,
    [bracket, opponentId, challengerObj.id]
  );

  const challengerFighter = useMemo<GauntletFighterInput>(
    () => ({
      id: challengerObj.id,
      name: challengerObj.name,
      assembly: challengerObj.assembly,
      wires: challengerObj.wires,
    }),
    [challengerObj]
  );

  const opponentFighter = useMemo<GauntletFighterInput>(
    () => ({
      id: opponentObj.id,
      name: opponentObj.name,
      assembly: opponentObj.assembly,
      wires: opponentObj.wires,
    }),
    [opponentObj]
  );

  const handleSnapshot = useCallback(
    (snap: GauntletSimSnapshot) => {
      setSnapshot(snap);
      if (snap.status !== "fighting" && recordedRunNonce !== runNonce) {
        setRecordedRunNonce(runNonce);
        setRecord((prev) => {
          const next: DailyRecord =
            snap.status === "challenger_win"
              ? { wins: prev.wins + 1, losses: prev.losses, streak: prev.streak + 1 }
              : snap.status === "opponent_win"
                ? { wins: prev.wins, losses: prev.losses + 1, streak: 0 }
                : prev;
          try {
            localStorage.setItem(
              `${GAUNTLET_RECORD_PREFIX}${challenge.dateKey}`,
              JSON.stringify(next)
            );
          } catch {
            // ignore storage errors
          }
          return next;
        });
      }
    },
    [recordedRunNonce, runNonce, challenge.dateKey]
  );

  const handleFight = () => {
    setSnapshot(null);
    setRunNonce((n) => n + 1);
    setRunning(true);
  };

  const postcardUrl = `/m/${encodeURIComponent(challengerObj.id)}/vs/${encodeURIComponent(
    opponentObj.id
  )}?date=${challenge.dateKey}`;

  const handleSharePostcard = () => {
    if (typeof window === "undefined") return;
    const fullUrl = `${window.location.origin}${postcardUrl}`;
    void navigator.clipboard?.writeText(fullUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const timeLeft = Math.max(
    0,
    challenge.durationSec - (snapshot?.elapsed ?? 0)
  );

  return (
    <div className="relative flex h-[calc(100dvh-56px)] w-full flex-col overflow-hidden bg-slate-950 text-white lg:flex-row">
      {/* Left 3D Arena Viewport */}
      <div className="relative flex-1">
        <GauntletCanvas
          challenge={challenge}
          challenger={challengerFighter}
          opponent={opponentFighter}
          running={running}
          slowMo={slowMo}
          runNonce={runNonce}
          onSnapshot={handleSnapshot}
        />

        {/* Top Challenge Banner */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-2 p-4">
          <div className="pointer-events-auto rounded-2xl border border-white/15 bg-slate-900/85 px-4 py-3 shadow-xl backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-300">
                <Calendar className="h-3 w-3" />
                Daily Gauntlet · {challenge.dateKey}
              </span>
              <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-sky-300">
                Budget: {challenge.partBudget} parts
              </span>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                <Trophy className="mr-1 inline h-3 w-3" />
                {record.wins}W–{record.losses}L
              </span>
              <VariantsSheet side="bottom" className="shrink-0" />
            </div>
            <h1 className="mt-1 text-lg font-black tracking-tight text-white">
              {challenge.title}
            </h1>
            <p className="text-xs text-slate-300">{challenge.arena.goalText}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {challenge.environmentField.zones.map((z) => (
                <span
                  key={z.id}
                  className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200"
                >
                  <Wind className="h-2.5 w-2.5" />
                  {z.label ?? ZONE_LABELS[z.kind] ?? z.kind}
                </span>
              ))}
            </div>
          </div>

          {/* Live Match Timer & Scoreboard */}
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/15 bg-slate-900/85 px-4 py-2.5 shadow-xl backdrop-blur-md">
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase text-sky-300">
                You (Blue)
              </div>
              <div className="text-lg font-black tabular-nums text-white">
                {snapshot?.challengerScore ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-white/10 px-3 py-1 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                Time
              </div>
              <div className="font-mono text-base font-black tabular-nums text-amber-300">
                {timeLeft.toFixed(1)}s
              </div>
            </div>
            <div className="text-left">
              <div className="text-[10px] font-bold uppercase text-rose-300">
                Rival (Red)
              </div>
              <div className="text-lg font-black tabular-nums text-white">
                {snapshot?.opponentScore ?? 0}
              </div>
            </div>
          </div>
        </div>

        {/* Outcome Banner */}
        {snapshot && snapshot.status !== "fighting" && (
          <div className="pointer-events-auto absolute left-1/2 top-28 z-20 w-[92%] max-w-md -translate-x-1/2 rounded-2xl border border-white/20 bg-slate-900/95 p-4 text-center shadow-2xl backdrop-blur-md">
            <div className="text-xs font-black uppercase tracking-wider text-amber-300">
              {snapshot.status === "challenger_win"
                ? "Victory!"
                : snapshot.status === "opponent_win"
                  ? "Defeated!"
                  : "Draw!"}
            </div>
            <p className="mt-1 text-sm font-semibold text-white">
              {snapshot.reason}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleFight}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-black text-slate-950 transition hover:bg-amber-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Rematch
              </button>
              <Link
                href={postcardUrl}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-black text-slate-950 transition hover:bg-sky-400"
              >
                <Share2 className="h-3.5 w-3.5" />
                Open Battle Postcard
              </Link>
              <button
                type="button"
                onClick={handleSharePostcard}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy VS Link
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Bottom Action Controls */}
        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <FloatingDock
            policy={GAUNTLET_DOCK_POLICY}
            placement="inline"
            pieces={
              <>
                <button
                  type="button"
                  onClick={handleFight}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 shadow-lg transition hover:bg-emerald-400 active:scale-95"
                >
                  {running ? (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      <span>Restart Clash</span>
                    </>
                  ) : (
                    <>
                      <Swords className="h-4 w-4" />
                      <span>Fight!</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSlowMo((s) => !s)}
                  aria-pressed={slowMo}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2.5 text-xs font-bold transition ${
                    slowMo
                      ? "bg-amber-500 text-slate-950"
                      : "border border-slate-200 bg-white text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  <Gauge className="h-3.5 w-3.5" />
                  <span>{slowMo ? "Slow-Mo 0.35×" : "Slow-Mo"}</span>
                </button>

                <Link
                  href={postcardUrl}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-700/30 bg-sky-50 px-3.5 py-2.5 text-xs font-bold text-sky-900 transition hover:bg-sky-100"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Battle Postcard</span>
                </Link>

                <Link
                  href="/workshop"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-100"
                >
                  <GitFork className="h-3.5 w-3.5" />
                  <span>Workshop</span>
                </Link>
              </>
            }
          />
        </div>
      </div>

      {/* Right Bracket & Contraption Sidebar */}
      <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-white/10 bg-slate-900/95 p-4 lg:w-80 lg:border-l lg:border-t-0">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            Your Contraption (Blue)
          </div>
          <div className="mt-2 space-y-1.5">
            {bracket.slice(0, 4).map((entry) => {
              const active = entry.id === challengerObj.id;
              return (
                <button
                  key={`c-${entry.id}`}
                  type="button"
                  onClick={() => {
                    setChallengerId(entry.id);
                    setRunning(false);
                    setRunNonce((n) => n + 1);
                  }}
                  className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                    active
                      ? "border-sky-400 bg-sky-500/20 text-white"
                      : "border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>{entry.name}</span>
                    <span className="font-mono text-[10px] text-sky-300">
                      {Object.keys(entry.assembly.parts).length}p ·{" "}
                      {Object.keys(entry.wires).length}w
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                    {entry.tagline}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-rose-300">
            <Flame className="h-3.5 w-3.5" />
            Today&apos;s Bracket Rivals (Red)
          </div>
          <div className="mt-2 space-y-1.5">
            {bracket
              .filter((b) => b.id !== challengerObj.id)
              .slice(0, 5)
              .map((entry) => {
                const active = entry.id === opponentObj.id;
                return (
                  <button
                    key={`o-${entry.id}`}
                    type="button"
                    onClick={() => {
                      setOpponentId(entry.id);
                      setRunning(false);
                      setRunNonce((n) => n + 1);
                    }}
                    className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? "border-rose-400 bg-rose-500/20 text-white"
                        : "border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>{entry.name}</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        {entry.rating}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                      by {entry.authorName} · {entry.tagline}
                    </p>
                  </button>
                );
              })}
          </div>
        </div>
      </aside>
    </div>
  );
}
