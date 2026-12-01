import { getExperienceProfile } from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { ArrowLeft, Flag, Rocket } from "lucide-react";
import Link from "next/link";

const modes = [
  { id: "lite", label: "Trials", icon: Flag },
  { id: "shipyard", label: "Spaceflight", icon: Rocket },
] as const;

const linkStyle = "inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300";

export function WorkshopNavigation({ mode }: { mode: (typeof modes)[number]["id"] }) {
  return (
    <nav aria-label="Workshop modes" className="flex shrink-0 items-center gap-0.5 rounded-xl bg-slate-950 p-0.5 text-slate-200">
      <Button render={<Link href="/games" />} className={linkStyle} aria-label="Back to games" title="Back to games">
        <ArrowLeft className="size-4" aria-hidden="true" />
      </Button>
      {modes.map(({ id, label, icon: Icon }) => (
        <Button
          key={id}
          render={<Link href={getExperienceProfile(id).route} shallow />}
          aria-label={label}
          aria-current={mode === id ? "page" : undefined}
          title={label}
          className={`${linkStyle} aria-[current=page]:bg-sky-200 aria-[current=page]:text-slate-950 hover:bg-slate-800 aria-[current=page]:hover:bg-sky-200`}
        >
          <Icon className="size-4" aria-hidden="true" />
          <span className="hidden md:inline">{label}</span>
        </Button>
      ))}
    </nav>
  );
}
