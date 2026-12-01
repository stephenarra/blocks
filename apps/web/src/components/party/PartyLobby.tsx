import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { PlayerState } from "@blocks/core";
import PartyBar, { type PartyBarProps } from "./PartyBar";
import {
  formatPlayers,
  getPartyGameStyle,
  partyGameList,
  SOLO_GAMES,
} from "./partyGames";

interface PartyLobbyProps {
  bar: PartyBarProps;
  members: readonly PlayerState[];
  onPickGame: (modeId: string) => void;
}

/** Where the group lands after joining, and returns to between games. */
export default function PartyLobby({ bar, members, onPickGame }: PartyLobbyProps) {
  return (
    <div className="min-h-screen bg-slate-950 px-4 py-4 text-white sm:px-8">
      <PartyBar {...bar} />

      <main className="mx-auto mt-10 max-w-3xl">
        <h1 className="text-3xl font-black tracking-tight">Pick a game</h1>
        <p className="mt-1.5 text-sm text-slate-400">
          {members.length > 1
            ? `${members.length} of you are here.`
            : "Share the code to bring friends in."}{" "}
          Everyone follows along, and you can switch games any time without
          leaving the party.
        </p>

        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {partyGameList.map((g) => {
            const { icon: Icon, tile } = getPartyGameStyle(g.id);
            return (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => onPickGame(g.id)}
                  className="group flex h-full w-full items-start gap-3.5 rounded-2xl border border-white/10 bg-slate-900/70 p-4 text-left transition hover:border-white/30 hover:bg-slate-900"
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tile}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold">{g.name}</span>
                    <span className="mt-0.5 block text-xs text-slate-400">
                      {g.tagline}
                    </span>
                    <span className="mt-2 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {g.cooperative ? "Co-op" : "Versus"} · {formatPlayers(g)}
                    </span>
                  </span>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-white" />
                </button>
              </li>
            );
          })}
        </ul>

        <p className="mt-8 text-xs text-slate-500">
          Playing alone?{" "}
          {SOLO_GAMES.map((g, i) => (
            <span key={g.href}>
              {i > 0 && " · "}
              <Link
                href={g.href}
                title={g.tagline}
                className="font-semibold text-slate-300 underline-offset-2 hover:text-white hover:underline"
              >
                {g.name}
              </Link>
            </span>
          ))}
        </p>
      </main>
    </div>
  );
}
