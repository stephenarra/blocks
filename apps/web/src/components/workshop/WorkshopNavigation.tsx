import { Button } from "@ui-sdk/react/button";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

export function WorkshopNavigation() {
  return (
    <Button
      render={<Link href="/games" />}
      className="inline-flex size-9 items-center justify-center rounded-lg bg-slate-950 text-slate-200 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300"
      aria-label="Back to games"
      title="Back to games"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
    </Button>
  );
}
