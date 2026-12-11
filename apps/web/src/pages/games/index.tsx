import { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowRight } from "lucide-react";
import {
  generateRoomCode,
  getExperienceProfile,
  isValidRoomCode,
  LIVE_SANDBOX_NAME,
  normalizeRoomCode,
} from "@blocks/core";
import Layout from "@/components/home/Layout";
import {
  EXPERIENCE_FAMILY_GROUPS,
  LAST_PARTY_KEY,
  PARTY_EXPERIENCE_PROFILE,
} from "@/components/party/partyGames";

const FREE_PLAY_PROFILE = getExperienceProfile("toybox");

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
      <div className="flex-1 bg-slate-950 px-5 py-10 text-white sm:py-14">
        <div className="mx-auto max-w-md">
          <h1 className="text-3xl font-bold tracking-tight">Games</h1>
          <section aria-labelledby="party-heading" className="mt-8">
            <h2 id="party-heading" className="text-lg font-semibold">
              {PARTY_EXPERIENCE_PROFILE.label}
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              {PARTY_EXPERIENCE_PROFILE.summary}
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

          <section aria-labelledby="sandbox-heading" className="mt-10">
            <h2 id="sandbox-heading" className="text-lg font-semibold">
              Free play
            </h2>
            <Link
              href="/sandbox"
              className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/60 px-4 py-3 transition hover:bg-white/10"
            >
              <span>
                <span className="block text-sm font-bold">
                  {LIVE_SANDBOX_NAME}
                </span>
                <span className="block text-sm text-slate-300">
                  {FREE_PLAY_PROFILE.summary}
                </span>
              </span>
              <ArrowRight
                aria-hidden="true"
                className="size-4 shrink-0 text-slate-400"
              />
            </Link>
          </section>

          {EXPERIENCE_FAMILY_GROUPS.map((group) => (
            <section
              key={group.family}
              aria-labelledby={`${group.family}-heading`}
              className="mt-10"
            >
              <h2 id={`${group.family}-heading`} className="text-lg font-semibold">
                {group.title}
              </h2>
              <ul className="mt-3 divide-y divide-white/10 rounded-xl border border-white/10 bg-slate-900/60">
                {group.variants.map((variant) => (
                  <li key={variant.variant}>
                    <Link
                      href={variant.href}
                      className="group flex items-center justify-between gap-3 rounded-lg px-4 py-3 text-white transition hover:bg-white/10 focus-visible:-outline-offset-2"
                    >
                      <span>
                        <span className="block text-sm font-bold">
                          {variant.title}
                        </span>
                        <span className="block text-sm text-slate-300">
                          {variant.description}
                        </span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-white" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Layout>
  );
}
