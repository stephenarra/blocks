"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  ArrowUpCircle,
  ChevronLeft,
  Copy,
  FastForward,
  Heart,
  Play,
  RotateCcw,
  Shield,
  Trash2,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import {
  DEFENSE_TOWER_KINDS,
  DEFENSE_TOWER_SPECS,
  getTowerEffectiveStats,
  getTowerSellRefund,
  getTowerUpgradeCost,
  type DefenseTowerKind,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { toast } from "@ui-sdk/react/toast";
import { cn } from "@/lib/utils";
import { DefenseScene } from "./DefenseScene";
import { useDefenseSession } from "./useDefenseSession";

interface DefenseArenaProps {
  code: string;
  /**
   * When embedded in a party, the party bar replaces the standalone back link,
   * room chip and connection pill (the group and its code are owned by the party).
   */
  leading?: React.ReactNode;
  /** Skip the multiplayer room and run the deterministic local simulation. */
  offline?: boolean;
}

export default function DefenseArena({
  code,
  leading,
  offline = false,
}: DefenseArenaProps) {
  const { data: session } = useSession();
  const playerName = session?.user?.name || "Defender";

  const {
    state,
    playerId,
    connectionMode,
    lastError,
    startMatch,
    placeTower,
    upgradeTower,
    sellTower,
    sendWaveNow,
  } = useDefenseSession(code, playerName, offline);

  const [selectedKind, setSelectedKind] = useState<DefenseTowerKind>("blaster");
  const [selectedTowerId, setSelectedTowerId] = useState<string | null>(null);

  const me = state.players[playerId];
  const myEnergy = me?.energy ?? 0;
  const connectedPlayers = Object.values(state.players).filter(
    (p) => p.connected
  );
  const selectedTower = selectedTowerId ? state.towers[selectedTowerId] : null;

  // Hotkeys 1–4 to pick towers, Esc to deselect
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "1") setSelectedKind("blaster");
      else if (e.key === "2") setSelectedKind("frost");
      else if (e.key === "3") setSelectedKind("cannon");
      else if (e.key === "4") setSelectedKind("tesla");
      else if (e.key === "Escape") setSelectedTowerId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast({
        title: `Copied room ${code}`,
        description: "Share the link so friends can defend with you.",
      });
    } catch {
      toast({
        title: `Room code: ${code}`,
        description: "Share this code at /defense to join.",
      });
    }
  };

  return (
    <div data-touch-chrome="" className="relative h-screen w-screen overflow-hidden bg-slate-950 text-white">
      <DefenseScene
        state={state}
        selectedKind={selectedKind}
        selectedTowerId={selectedTowerId}
        onPlaceTower={(x, z) => {
          placeTower(selectedKind, x, z);
          setSelectedTowerId(null);
        }}
        onSelectTower={setSelectedTowerId}
      />

      {/* Top HUD Bar */}
      <header className="pointer-events-none absolute inset-x-0 top-3 z-20 flex items-center justify-between gap-2 px-3">
        {/* Top-Left: party bar when embedded, else Back + Room Code + Connection Pill */}
        {leading ? (
          <div className="pointer-events-auto">{leading}</div>
        ) : (
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/90 p-1 pr-3 shadow-xl backdrop-blur-xl">
            <Link
              href="/games"
              aria-label="Back to games"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="flex items-center gap-1.5 rounded-full bg-slate-800 px-2.5 py-1 text-xs font-bold tracking-wider text-white hover:bg-slate-700"
            >
              <Shield className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>{code}</span>
              <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
            </button>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                connectionMode === "authoritative"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : connectionMode === "local"
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-slate-700/60 text-slate-300"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  connectionMode === "authoritative"
                    ? "bg-emerald-400"
                    : connectionMode === "local"
                      ? "bg-amber-400"
                      : "animate-pulse bg-slate-400"
                )}
              />
              {connectionMode === "authoritative"
                ? "Server Authoritative"
                : connectionMode === "local"
                  ? "Solo Local"
                  : "Connecting…"}
            </span>
          </div>
        )}

        {/* Top-Center: Match Stats (Wave, Base HP, Energy, Send Wave) */}
        <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-slate-700/80 bg-slate-900/90 px-4 py-1.5 shadow-xl backdrop-blur-xl">
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <span className="text-slate-400">WAVE</span>
            <span className="tabular-nums text-white">
              {state.wave} / {state.totalWaves}
            </span>
          </div>

          <div className="h-4 w-px bg-slate-700" />

          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-400">
            <Heart className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="tabular-nums">
              {state.baseHp} / {state.maxBaseHp}
            </span>
          </div>

          <div className="h-4 w-px bg-slate-700" />

          <div className="flex items-center gap-1 text-xs font-bold text-amber-300">
            <Zap className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="tabular-nums">{myEnergy}</span>
          </div>

          {state.phase === "playing" &&
            state.spawnQueue.length === 0 &&
            state.nextWaveIn > 0 &&
            state.wave < state.totalWaves && (
              <Button
                onClick={sendWaveNow}
                className="ml-1 inline-flex h-7 items-center gap-1 rounded-full border-none bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-500"
              >
                <FastForward className="h-3 w-3" aria-hidden="true" />
                <span>Next Wave ({Math.ceil(state.nextWaveIn)}s) +15⚡</span>
              </Button>
            )}
        </div>

        {/* Top-Right: Defenders Count */}
        <div className="pointer-events-auto hidden items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-slate-200 shadow-xl backdrop-blur-xl sm:flex">
          <Users className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          <span>{Math.max(1, connectedPlayers.length)} defending</span>
          <span className="text-slate-500">·</span>
          <span className="tabular-nums text-emerald-300">
            {state.totalKills} kills
          </span>
        </div>
      </header>

      {/* Subtle Error Banner */}
      {lastError && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full border border-rose-500/40 bg-rose-950/90 px-3.5 py-1 text-xs font-semibold text-rose-200 shadow-lg backdrop-blur-md">
          {lastError}
        </div>
      )}

      {/* Selected Tower Upgrade / Sell Card */}
      {selectedTower && state.phase === "playing" && (
        <aside className="pointer-events-auto absolute right-4 top-20 z-20 flex w-60 flex-col gap-3 rounded-2xl border border-slate-700/90 bg-slate-900/95 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-white">
                {DEFENSE_TOWER_SPECS[selectedTower.kind].label}
              </div>
              <div className="text-[11px] font-semibold text-amber-300">
                Level {selectedTower.level} / 3
              </div>
            </div>
            <span
              className="h-3.5 w-3.5 rounded-full ring-2 ring-white/20"
              style={{
                backgroundColor: DEFENSE_TOWER_SPECS[selectedTower.kind].color,
              }}
            />
          </div>

          {(() => {
            const stats = getTowerEffectiveStats(selectedTower);
            const upgradeCost = getTowerUpgradeCost(selectedTower);
            const refund = getTowerSellRefund(selectedTower);
            const canUpgrade =
              selectedTower.level < 3 && myEnergy >= upgradeCost;
            const isOwner = selectedTower.ownerId === playerId;
            return (
              <>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-800/80 p-2.5 text-[11px]">
                  <div className="text-slate-400">Damage</div>
                  <div className="text-right font-bold tabular-nums text-white">
                    {stats.damage}
                  </div>
                  <div className="text-slate-400">Range</div>
                  <div className="text-right font-bold tabular-nums text-white">
                    {stats.range}m
                  </div>
                  <div className="text-slate-400">Fire Rate</div>
                  <div className="text-right font-bold tabular-nums text-white">
                    {(1 / stats.fireInterval).toFixed(1)}/s
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  {selectedTower.level < 3 ? (
                    <Button
                      disabled={!canUpgrade}
                      onClick={() => upgradeTower(selectedTower.id)}
                      className="flex h-9 items-center justify-center gap-1.5 rounded-xl border-none bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                    >
                      <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Upgrade ({upgradeCost}⚡)</span>
                    </Button>
                  ) : (
                    <div className="rounded-xl bg-amber-500/15 py-1.5 text-center text-[11px] font-bold text-amber-300">
                      Max Level Reached
                    </div>
                  )}

                  {isOwner && (
                    <Button
                      onClick={() => {
                        sellTower(selectedTower.id);
                        setSelectedTowerId(null);
                      }}
                      className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sell (+{refund}⚡)</span>
                    </Button>
                  )}
                </div>
              </>
            );
          })()}
        </aside>
      )}

      {/* Lobby / Victory / Defeat Overlay */}
      {state.phase !== "playing" && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-slate-700/80 bg-slate-900/95 p-7 text-center shadow-2xl">
            {state.phase === "lobby" && (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/20 text-sky-400">
                  <Shield className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="text-2xl font-black tracking-tight text-white">
                  Blocks Tower Defense
                </h1>
                <p className="text-sm text-slate-300">
                  Build Pulse Turrets, Cryo Coils, Mortar Cannons, and Arc
                  Spires to defend the Base Core across 10 escalating waves.
                  Every defender shares kill bounties on an authoritative server
                  loop.
                </p>
                <Button
                  data-testid="start-defense-match"
                  onClick={startMatch}
                  className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border-none bg-emerald-500 text-sm font-bold text-slate-950 shadow-lg hover:bg-emerald-400"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Start Wave 1</span>
                </Button>
              </>
            )}

            {state.phase === "victory" && (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
                  <Trophy className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="text-2xl font-black tracking-tight text-amber-300">
                  Base Defended!
                </h1>
                <p className="text-sm text-slate-300">
                  You survived all {state.totalWaves} waves with{" "}
                  <strong className="text-white">{state.baseHp} HP</strong> left
                  and <strong className="text-white">{state.totalKills}</strong>{" "}
                  enemies defeated.
                </p>
                <Button
                  onClick={startMatch}
                  className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border-none bg-emerald-500 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Play Again</span>
                </Button>
              </>
            )}

            {state.phase === "defeat" && (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
                  <Shield className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="text-2xl font-black tracking-tight text-rose-400">
                  Core Breached on Wave {state.wave}
                </h1>
                <p className="text-sm text-slate-300">
                  Your team stopped{" "}
                  <strong className="text-white">{state.totalKills}</strong>{" "}
                  invaders. Try pairing Cryo Coils with Mortar Cannons at the
                  bends!
                </p>
                <Button
                  onClick={startMatch}
                  className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border-none bg-sky-500 text-sm font-bold text-slate-950 hover:bg-sky-400"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry Match</span>
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Bottom Tower Selection Bar */}
      {state.phase === "playing" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-700/90 bg-slate-900/92 p-2 shadow-2xl backdrop-blur-xl">
            {DEFENSE_TOWER_KINDS.map((kind, idx) => {
              const spec = DEFENSE_TOWER_SPECS[kind];
              const active = selectedKind === kind;
              const affordable = myEnergy >= spec.cost;
              return (
                <button
                  key={kind}
                  type="button"
                  data-testid={`defense-tower-${kind}`}
                  onClick={() => {
                    setSelectedKind(kind);
                    setSelectedTowerId(null);
                  }}
                  className={cn(
                    "flex min-w-[116px] flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition-all",
                    active
                      ? "border-sky-400 bg-slate-800 shadow-md"
                      : "border-slate-700/80 bg-slate-900/60 hover:bg-slate-800/80",
                    !affordable && "opacity-50"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: spec.color }}
                      />
                      {spec.label}
                    </span>
                    <kbd className="rounded bg-slate-700 px-1 text-[10px] font-bold text-slate-300">
                      {idx + 1}
                    </kbd>
                  </div>
                  <div className="flex w-full items-center justify-between text-[11px]">
                    <span className="truncate text-slate-400">
                      {kind === "blaster"
                        ? "Fast laser"
                        : kind === "frost"
                          ? "Slow AoE"
                          : kind === "cannon"
                            ? "Blast AoE"
                            : "3× Chain"}
                    </span>
                    <span
                      className={cn(
                        "font-bold tabular-nums",
                        affordable ? "text-amber-300" : "text-rose-400"
                      )}
                    >
                      {spec.cost}⚡
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
