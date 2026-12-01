import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, LayoutGrid, LogOut } from "lucide-react";
import {
  getGameMode,
  getGameEngine,
  PARTY_HUB_MODE_ID,
  type PlayerState,
} from "@blocks/core";
import { getPartyGameStyle, LAST_PARTY_KEY, partyGameList } from "./partyGames";

export type PartyConnection = "live" | "solo" | "connecting";

export interface PartyBarProps {
  code: string;
  members: readonly PlayerState[];
  selfId: string | null;
  activeModeId: string;
  connection: PartyConnection;
  rttMs: number | null;
  onSwitchGame: (modeId: string) => void;
}

const MAX_AVATARS = 5;

/**
 * The one piece of chrome every party screen shares: leave, invite code,
 * who's here, and the game switcher. The group persists while games change.
 */
export default function PartyBar({
  code,
  members,
  selfId,
  activeModeId,
  connection,
  rttMs,
  onSwitchGame,
}: PartyBarProps) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);

  const active = getGameMode(activeModeId);
  const inHub = getGameEngine(active) === "hub";
  const shown = members.slice(0, MAX_AVATARS);
  const extra = Math.max(0, members.length - shown.length);

  const copyInvite = () => {
    if (typeof window === "undefined") return;
    void navigator.clipboard?.writeText(`${window.location.origin}/play/${code}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="relative flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5 rounded-2xl border border-white/15 bg-slate-900/90 p-1 pr-2 backdrop-blur-md">
        <Link
          href="/games"
          onClick={() => {
            try {
              localStorage.removeItem(LAST_PARTY_KEY);
            } catch {
              // storage unavailable — nothing to forget
            }
          }}
          title="Leave party"
          aria-label="Leave party"
          className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4 rotate-180" />
        </Link>

        <button
          type="button"
          onClick={copyInvite}
          title="Copy invite link"
          className="flex items-center gap-1.5 rounded-xl bg-white/5 px-2.5 py-1.5 font-mono text-sm font-black tracking-widest text-sky-300 transition hover:bg-white/10"
        >
          {code}
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>

        <div
          className="ml-1 flex items-center"
          title={members
            .map((m) => `${m.name}${m.id === selfId ? " (you)" : ""}`)
            .join(", ")}
        >
          {shown.map((m, i) => (
            <span
              key={m.id}
              className={`flex h-6 w-6 items-center justify-center rounded-full border-2 border-slate-900 text-[10px] font-black text-slate-950 ${
                i > 0 ? "-ml-1.5" : ""
              } ${m.id === selfId ? "ring-2 ring-white/70" : ""}`}
              style={{ backgroundColor: m.color }}
            >
              {m.name.replace(/\D/g, "") || m.name[0]}
            </span>
          ))}
          {extra > 0 && (
            <span className="-ml-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-slate-900 bg-slate-700 text-[10px] font-bold text-white">
              +{extra}
            </span>
          )}
        </div>

        <span
          className={`ml-1 h-2 w-2 rounded-full ${
            connection === "live"
              ? "bg-emerald-400"
              : connection === "solo"
                ? "bg-sky-400"
                : "animate-pulse bg-amber-400"
          }`}
          title={
            connection === "live"
              ? `Connected${rttMs !== null ? ` · ${rttMs}ms` : ""}`
              : connection === "solo"
                ? "Offline — playing solo"
                : "Connecting…"
          }
        />
      </div>

      {/* Game switcher */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className="flex items-center gap-2 rounded-2xl border border-white/15 bg-slate-900/90 px-3 py-2 text-xs font-bold text-white backdrop-blur-md transition hover:bg-slate-800"
        >
          {inHub ? (
            <LayoutGrid className="h-4 w-4 text-slate-300" />
          ) : (
            (() => {
              const { icon: Icon } = getPartyGameStyle(active.id);
              return <Icon className="h-4 w-4 text-slate-300" />;
            })()
          )}
          <span>{inHub ? "Choose a game" : active.name}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition ${open ? "rotate-180" : ""}`}
          />
        </button>

        {open && (
          <>
            <button
              type="button"
              aria-label="Close game menu"
              className="fixed inset-0 z-30 cursor-default"
              onClick={() => setOpen(false)}
            />
            <ul
              role="listbox"
              className="absolute left-0 top-full z-40 mt-2 w-64 overflow-hidden rounded-2xl border border-white/15 bg-slate-900/98 p-1.5 shadow-2xl backdrop-blur-xl"
            >
              {partyGameList.map((g) => {
                const { icon: Icon, tile } = getPartyGameStyle(g.id);
                const isActive = g.id === active.id;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        setOpen(false);
                        if (!isActive) onSwitchGame(g.id);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/10 ${
                        isActive ? "bg-white/10" : ""
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tile}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 text-xs font-bold text-white">
                        {g.name}
                      </span>
                      {isActive && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                    </button>
                  </li>
                );
              })}
              {!inHub && (
                <li className="mt-1 border-t border-white/10 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSwitchGame(PARTY_HUB_MODE_ID);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
                  >
                    <LayoutGrid className="h-4 w-4" />
                    All games
                  </button>
                </li>
              )}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
