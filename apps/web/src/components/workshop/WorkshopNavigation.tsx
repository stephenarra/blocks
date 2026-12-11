import { Button } from "@ui-sdk/react/button";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { getExperienceProfile, type ExperienceLevel } from "@blocks/core";

export interface WorkshopNavigationProps {
  /** Target experience profile for the back button (defaults to `"party"` -> `/games`). */
  backTo?: ExperienceLevel;
}

export function WorkshopNavigation({
  backTo = "party",
}: WorkshopNavigationProps = {}) {
  const target = getExperienceProfile(backTo);
  const label = backTo === "party" ? "Back to games" : `Back to ${target.label}`;

  return (
    <Button
      render={<Link href={target.route} />}
      className="inline-flex size-9 items-center justify-center rounded-lg bg-slate-950 text-slate-200 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300"
      aria-label={label}
      title={label}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
    </Button>
  );
}
