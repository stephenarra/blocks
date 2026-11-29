import { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowRight, Gamepad2, Hammer, PersonStanding, Sparkles } from "lucide-react";
import {
  BUILTIN_GAME_MODES,
  generateRoomCode,
  normalizeRoomCode,
} from "@blocks/core";

export default function PlayLobbyPage() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");

  const handleCreateRoom = () => {
    const code = generateRoomCode();
    void router.push(`/play/${code}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeRoomCode(joinCode);
    if (clean.length === 4) {
      void router.push(`/play/${clean}`);
    }
  };

  return (
    <>
      <Head>
        <title>Blocks Party — Live 3D Multiplayer</title>
      </Head>
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-4 py-12 text-white">
        <div className="w-full max-w-xl">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white"
          >
            ← Back to Blocks
          </Link>

          <div className="mt-4 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/30">
              <Gamepad2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-3xl font-black tracking-tight">
                Blocks Party Arena
              </h1>
              <p className="text-sm text-slate-400">
                Low-latency live 3D multiplayer — zero install, instant room codes.
              </p>
            </div>
          </div>

          {/* Create or Join */}
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleCreateRoom}
              className="group flex flex-col justify-between rounded-2xl border border-sky-400/30 bg-sky-500/10 p-5 text-left transition hover:bg-sky-500/20"
            >
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                  <Sparkles className="h-3 w-3" /> Instant Room
                </div>
                <h2 className="mt-3 text-lg font-bold text-white">
                  Create Party Room
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  Generate a 4-letter code and share a link — or open a 2nd tab to test solo.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-sky-400 group-hover:translate-x-0.5 transition">
                Launch Room <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </button>

            <form
              onSubmit={handleJoinRoom}
              className="flex flex-col justify-between rounded-2xl border border-white/15 bg-slate-900/90 p-5"
            >
              <div>
                <h2 className="text-lg font-bold text-white">Join With Code</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Enter a friend&apos;s 4-letter room code to jump straight in.
                </p>
                <input
                  type="text"
                  maxLength={4}
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(normalizeRoomCode(e.target.value))
                  }
                  placeholder="ABCD"
                  className="mt-3 w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-center font-mono text-xl font-black tracking-[0.35em] text-white uppercase placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={joinCode.length !== 4}
                className="mt-3 w-full rounded-xl bg-white py-2 text-xs font-black text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join Room
              </button>
            </form>
          </div>

          {/* Featured Built-in Modes */}
          <div className="mt-8">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Built-in Modes
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {BUILTIN_GAME_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    const code = generateRoomCode();
                    void router.push(`/play/${code}?mode=${encodeURIComponent(m.id)}`);
                  }}
                  className="rounded-xl border border-white/10 bg-slate-900/60 p-4 text-left transition hover:border-sky-400/40 hover:bg-slate-900"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-white">
                      {m.name}
                    </span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                      {m.cooperative ? "Co-op" : "Versus"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-400">{m.description}</p>
                  <div className="mt-3 flex items-center gap-3 text-[11px] font-semibold text-slate-300">
                    {m.roles.includes("player") ? (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <Sparkles className="h-3 w-3" /> {m.buildDurationSec ?? 60}s Build → Battle
                      </span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <Hammer className="h-3 w-3 text-sky-400" /> Architect
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <PersonStanding className="h-3 w-3 text-emerald-400" />{" "}
                          Runner
                        </span>
                      </>
                    )}
                    <span className="text-slate-500">· {m.roundDurationSec}s</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
