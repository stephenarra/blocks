import { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  ArrowRight,
  Gamepad2,
  Hammer,
  Rocket,
  Shield,
  Sparkles,
  Swords,
} from "lucide-react";
import {
  CONTRAPTION_ARENA_MODE_ID,
  generateRoomCode,
  normalizeRoomCode,
} from "@blocks/core";
import Layout from "@/components/home/Layout";

export default function GamesHubPage() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");

  const launchPartyMode = (modeId: string) => {
    const code = generateRoomCode();
    void router.push(`/play/${code}?mode=${encodeURIComponent(modeId)}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeRoomCode(joinCode);
    if (clean.length === 4) {
      void router.push(`/play/${clean}`);
    }
  };

  return (
    <Layout>
      <Head>
        <title>Games — Blocks</title>
      </Head>
      <div className="min-h-[calc(100vh-4.5rem)] bg-slate-950 px-4 py-10 text-white sm:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Header */}
          <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-8 md:flex-row md:items-end">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-300 ring-1 ring-sky-400/30">
                <Gamepad2 className="h-3.5 w-3.5" />
                Zero-Install 3D Games
              </div>
              <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
                Blocks Games
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-slate-400">
                Build contraptions in seconds, battle friends in instant 4-letter party rooms, or save any creation as a Playable 3D Postcard.
              </p>
            </div>

            {/* Quick Join with 4-letter Code */}
            <form
              onSubmit={handleJoinRoom}
              className="flex items-center gap-2 rounded-2xl border border-white/15 bg-slate-900/90 p-2"
            >
              <input
                type="text"
                maxLength={4}
                value={joinCode}
                onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                placeholder="CODE"
                className="w-28 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-center font-mono text-sm font-black tracking-[0.25em] text-white uppercase placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={joinCode.length !== 4}
                className="rounded-xl bg-white px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join Room
              </button>
            </form>
          </div>

          {/* Featured: Build & Battle (Contraption Arena) */}
          <div className="mt-8 rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/15 via-slate-900 to-sky-500/10 p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" /> Featured Party Game
                </div>
                <h2 className="mt-3 text-2xl font-black tracking-tight sm:text-3xl">
                  Build &amp; Battle — Contraption Arena
                </h2>
                <p className="mt-2 text-sm text-slate-300">
                  Everyone gets <strong>60 seconds</strong> in a magnetic-socket workshop to snap together a custom battle ship, then all contraptions drop into a shared ring-out &amp; blaster arena. Works solo (with a training drone) or with up to 8 friends!
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => launchPartyMode(CONTRAPTION_ARENA_MODE_ID)}
                  className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-6 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 active:scale-95"
                >
                  <Swords className="h-4 w-4" />
                  <span>Start Battle Room</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Multiplayer Party & Co-op */}
          <div className="mt-10">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Live Multiplayer &amp; Co-op
            </h3>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-slate-900/70 p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                      <Hammer className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                      Versus · Live Edit
                    </span>
                  </div>
                  <h4 className="mt-4 text-lg font-bold">
                    Architect vs. Runner
                  </h4>
                  <p className="mt-1 text-xs text-slate-400">
                    One player sculpts walls and traps live in 3D while runners sprint and jump to reach the Gold Beacon.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => launchPartyMode("architect_vs_runner")}
                  className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-sky-400 hover:text-sky-300"
                >
                  Create Room <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-slate-900/70 p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                      Co-op · Live Edit
                    </span>
                  </div>
                  <h4 className="mt-4 text-lg font-bold">Sky Bridge Co-op</h4>
                  <p className="mt-1 text-xs text-slate-400">
                    Sculpt bridges and stairs in mid-air right beneath your teammate&apos;s feet before the clock expires.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => launchPartyMode("coop_bridge")}
                  className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 hover:text-emerald-300"
                >
                  Create Room <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-slate-900/70 p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-400">
                      <Shield className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                      Co-op · Waves
                    </span>
                  </div>
                  <h4 className="mt-4 text-lg font-bold">3D Tower Defense</h4>
                  <p className="mt-1 text-xs text-slate-400">
                    Place Pulse Turrets, Cryo Coils, and Tesla Arcs together to defend the crystal core across 10 waves.
                  </p>
                </div>
                <Link
                  href="/defense"
                  className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-purple-400 hover:text-purple-300"
                >
                  Open Defense Lobby <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>

          {/* Solo Games */}
          <div className="mt-10">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Solo
            </h3>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Link
                href="/shipyard"
                className="group flex items-center justify-between rounded-2xl border border-white/10 bg-slate-900/70 p-5 transition hover:border-sky-400/40 hover:bg-slate-900"
              >
                <div className="flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                    <Rocket className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-white">
                      Shipyard — Build &amp; Fly
                    </h4>
                    <p className="mt-1 text-xs text-slate-400">
                      Snap wings, thrusters, gyros, and blasters onto magnetic sockets, test-fly through asteroids, or launch straight into Build &amp; Battle.
                    </p>
                  </div>
                </div>
                <ArrowRight className="ml-4 h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-1 group-hover:text-sky-400" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
