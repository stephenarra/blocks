"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { Layers } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { EXPERIENCE_FAMILY_GROUPS } from "@/components/party/partyGames";
import { cn } from "@/lib/utils";

export function VariantsChip({
  className,
  ...props
}: ComponentProps<typeof PopoverTrigger>) {
  return (
    <PopoverTrigger
      {...props}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-500 bg-white px-3 text-xs font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 data-open:border-slate-900 data-open:bg-slate-900 data-open:text-white",
        className
      )}
    >
      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
      Variants
    </PopoverTrigger>
  );
}

function VariantRows() {
  return (
    <div className="mt-2">
      {EXPERIENCE_FAMILY_GROUPS.map((group) => (
        <section key={group.family} aria-labelledby={`variants-${group.family}`}>
          <h3
            id={`variants-${group.family}`}
            className="px-2 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-600"
          >
            {group.title}
          </h3>
          <ul>
            {group.variants.map((variant) => (
              <li key={variant.variant}>
                <Link
                  href={variant.href}
                  className="block rounded-lg px-2 py-2 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  <span className="block text-sm font-semibold text-slate-900">
                    {variant.title}
                  </span>
                  <span className="block text-xs leading-snug text-slate-600">
                    {variant.description}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function VariantsSheet({
  className,
  side = "bottom",
}: {
  className?: string;
  side?: ComponentProps<typeof PopoverContent>["side"];
}) {
  return (
    <Popover presentation="auto">
      <VariantsChip className={className} />
      <PopoverContent
        side={side}
        sideOffset={8}
        className="max-h-[80dvh] overflow-y-auto overscroll-contain bg-white p-3 text-slate-900 data-[presentation=popover]:w-80 data-[presentation=sheet]:w-full"
      >
        <PopoverTitle className="px-2 text-sm font-bold text-slate-900">
          Variants
        </PopoverTitle>
        <PopoverDescription className="px-2 text-xs text-slate-600">
          Design, strategy, and learning.
        </PopoverDescription>
        <VariantRows />
      </PopoverContent>
    </Popover>
  );
}
