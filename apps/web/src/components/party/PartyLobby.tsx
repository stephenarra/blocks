import { getGameEngine } from "@blocks/core";
import { ArrowRight } from "lucide-react";
import PartyBar, { type PartyBarProps } from "./PartyBar";
import { formatPlayers, getPartyGameStyle, partyGameList } from "./partyGames";

interface PartyLobbyProps {
  bar: PartyBarProps;
  onPickGame: (modeId: string) => void;
}

/** Where the group lands after joining, and returns to between games. */
export default function PartyLobby({ bar, onPickGame }: PartyLobbyProps) {
  return (
    <div className="min-h-screen bg-slate-950 px-4 py-4 text-white sm:px-8">
      <PartyBar {...bar} />

      <section className="mx-auto mt-10 max-w-3xl">
        <h1 className="text-3xl font-bold tracking-tight">
          Choose what to play
        </h1>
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
                    <span className="mt-2 block text-xs text-slate-400">
                      {getGameEngine(g) === "sandbox"
                        ? "Free play · Join anytime"
                        : `${
                            g.cooperative ? "Co-op" : "Versus"
                          } · ${formatPlayers(g)}`}
                    </span>
                  </span>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-white" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
