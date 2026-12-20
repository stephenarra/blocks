import { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowRight, Hammer } from "lucide-react";
import {
  generateRoomCode,
  getGameEngine,
  isValidRoomCode,
  normalizeRoomCode,
} from "@blocks/core";
import Layout from "@/components/home/Layout";
import {
  getPartyGameStyle,
  LAST_PARTY_KEY,
  partyGameList,
} from "@/components/party/partyGames";

const SOLO_PARTY_GAMES = partyGameList.filter(
  (game) => getGameEngine(game) !== "sandbox"
);

export default function GamesPage() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");
  const [lastParty, setLastParty] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_PARTY_KEY);
      if (saved && isValidRoomCode(saved)) setLastParty(saved);
    } catch {
      // storage unavailable — skip the rejoin shortcut
    }
  }, []);

  const createParty = () => {
    void router.push(`/play/${generateRoomCode()}`);
  };

  const joinParty = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeRoomCode(joinCode);
    if (clean.length === 4) void router.push(`/play/${clean}`);
  };

  const playSolo = (modeId: string) => {
    void router.push(
      `/play/${generateRoomCode()}?mode=${encodeURIComponent(modeId)}&solo=1`
    );
  };

  return (
    <Layout>
      <Head>
        <title>Games — Blocks</title>
      </Head>
      <div className="flex-1 bg-slate-950 px-5 py-10 text-white sm:py-14">
        <div className="mx-auto max-w-2xl">
          <h1 className="text-3xl font-bold tracking-tight">Games</h1>
          <p className="mt-2 text-sm text-slate-400">
            Play a game on your own, or start a party and switch between games
            together.
          </p>

          <section
            aria-labelledby="party-heading"
            className="mt-8 rounded-2xl border border-white/10 bg-slate-900/70 p-5"
          >
            <h2 id="party-heading" className="text-lg font-semibold">
              Play with a party
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Start a party, share the room code, then pick games together.
              Everyone stays in the party while you switch.
            </p>

            <button
              type="button"
              onClick={createParty}
              className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-slate-950 transition hover:bg-slate-200 active:scale-[0.99]"
            >
              Start a party
            </button>

            <form onSubmit={joinParty} className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={4}
                value={joinCode}
                onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                placeholder="Room code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-label="Party code"
                className="border-white/15 h-11 w-full rounded-xl border bg-slate-900 px-3 text-center font-mono text-sm font-black uppercase tracking-[0.3em] text-white placeholder:font-sans placeholder:font-medium placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={joinCode.length !== 4}
                className="border-white/15 h-11 shrink-0 rounded-xl border bg-slate-900 px-5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join party
              </button>
            </form>

            {lastParty && (
              <Link
                href={`/play/${lastParty}`}
                className="mt-3 flex items-center justify-between rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-2.5 text-sm font-semibold text-sky-200 transition hover:bg-sky-500/20"
              >
                <span>
                  Rejoin party{" "}
                  <span className="ml-1 font-mono font-black tracking-widest">
                    {lastParty}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </section>

          <section aria-labelledby="games-heading" className="mt-10">
            <div>
              <h2 id="games-heading" className="text-lg font-semibold">
                Play solo
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Jump into any of these games right away.
              </p>
            </div>

            <ul className="mt-4 divide-y divide-white/10 rounded-2xl border border-white/10 bg-slate-900/60">
              <li>
                <Link
                  href="/workshop"
                  className="group flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-white transition hover:bg-white/10"
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                      <Hammer className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold">
                        Build &amp; Race
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-400">
                        Build a contraption and race it through 3D physics
                        stages.
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-300">
                    Play solo
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:text-white" />
                  </span>
                </Link>
              </li>

              {SOLO_PARTY_GAMES.map((game) => {
                const { icon: Icon, tile } = getPartyGameStyle(game.id);
                return (
                  <li key={game.id}>
                    <button
                      type="button"
                      onClick={() => playSolo(game.id)}
                      className="group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-white transition hover:bg-white/10"
                    >
                      <span className="flex min-w-0 items-center gap-3.5">
                        <span
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tile}`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold">
                            {game.name}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-400">
                            {game.tagline}
                          </span>
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-300">
                        Play solo
                        <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:text-white" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </Layout>
  );
}
