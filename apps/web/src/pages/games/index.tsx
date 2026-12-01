import { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowRight, Plus } from "lucide-react";
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from "@blocks/core";
import Layout from "@/components/home/Layout";
import { LAST_PARTY_KEY, SOLO_GAMES } from "@/components/party/partyGames";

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

  return (
    <Layout>
      <Head>
        <title>Games — Blocks</title>
      </Head>
      <div className="min-h-[calc(100vh-4.5rem)] bg-slate-950 px-4 py-14 text-white">
        <div className="mx-auto max-w-md">
          <h1 className="text-3xl font-black tracking-tight">Play together</h1>
          <p className="mt-2 text-sm text-slate-400">
            Start a party, share the code, then play any game as a group and
            switch games without anyone re-joining.
          </p>

          <button
            type="button"
            onClick={createParty}
            className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-sm font-black text-slate-950 transition hover:bg-slate-200 active:scale-[0.99]"
          >
            <Plus className="h-4 w-4" />
            Start a party
          </button>

          <form onSubmit={joinParty} className="mt-3 flex gap-2">
            <input
              type="text"
              maxLength={4}
              value={joinCode}
              onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
              placeholder="CODE"
              aria-label="Party code"
              className="h-11 w-full rounded-xl border border-white/15 bg-slate-900 px-3 text-center font-mono text-sm font-black uppercase tracking-[0.3em] text-white placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={joinCode.length !== 4}
              className="h-11 shrink-0 rounded-xl border border-white/15 bg-slate-900 px-5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Join
            </button>
          </form>

          {lastParty && (
            <Link
              href={`/play/${lastParty}`}
              className="mt-3 flex items-center justify-between rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-2.5 text-sm font-semibold text-sky-200 transition hover:bg-sky-500/20"
            >
              <span>
                Rejoin your party{" "}
                <span className="ml-1 font-mono font-black tracking-widest">
                  {lastParty}
                </span>
              </span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}

          <div className="mt-12">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Solo
            </h2>
            <ul className="mt-3 divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60">
              {SOLO_GAMES.map((g) => (
                <li key={g.href}>
                  <Link
                    href={g.href}
                    className="group flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-white/5"
                  >
                    <span>
                      <span className="block text-sm font-bold">{g.name}</span>
                      <span className="block text-xs text-slate-400">
                        {g.tagline}
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-white" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Layout>
  );
}
