import { useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { ChevronLeft, Play, Shield, Users } from "lucide-react";
import { generateRoomCode, normalizeRoomCode } from "@blocks/core";
import { Button } from "@ui-sdk/react/button";

export default function DefenseLobbyPage() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");

  const handleCreateRoom = () => {
    const code = generateRoomCode();
    void router.push(`/defense/${code}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(joinCode);
    if (!normalized) return;
    void router.push(`/defense/${normalized}`);
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-white">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
        <Link
          href="/dashboard"
          className="mb-6 inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Dashboard</span>
        </Link>

        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/20 text-sky-400">
          <Shield className="h-6 w-6" aria-hidden="true" />
        </div>

        <h1 className="text-3xl font-black tracking-tight text-white">
          Tower Defense
        </h1>
        <p className="mt-2 text-sm text-slate-300">
          Co-op 3D tower defense running on an authoritative Cloudflare Durable
          Object loop. Zero host advantage—build, upgrade, and hold the Base
          Core across 10 waves.
        </p>

        <Button
          data-testid="create-defense-room"
          onClick={handleCreateRoom}
          className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-none bg-emerald-500 text-sm font-bold text-slate-950 shadow-lg hover:bg-emerald-400"
        >
          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          <span>Create Defense Room</span>
        </Button>

        <div className="my-5 flex items-center gap-3 text-xs font-semibold text-slate-500">
          <div className="h-px flex-1 bg-slate-800" />
          <span>OR JOIN A FRIEND</span>
          <div className="h-px flex-1 bg-slate-800" />
        </div>

        <form onSubmit={handleJoinRoom} className="flex gap-2">
          <input
            type="text"
            maxLength={6}
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="ROOM CODE"
            className="h-11 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-sm font-bold tracking-widest text-white placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
          <Button
            type="submit"
            disabled={!normalizeRoomCode(joinCode)}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border-none bg-sky-500 px-4 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Join</span>
          </Button>
        </form>
      </div>
    </main>
  );
}
