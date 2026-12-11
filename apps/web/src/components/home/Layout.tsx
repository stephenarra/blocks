import Link from "next/link";
import { useRouter } from "next/router";

import { UserDropdown } from "./UserDropdown";
import Logo from "@/components/shared/Logo";
import { cn } from "@/lib/utils";

const items = [
  { title: "Studio", href: "/dashboard", paths: ["/dashboard", "/m"] },
  {
    title: "Games",
    href: "/games",
    paths: ["/games", "/play", "/workshop", "/sandbox", "/defense", "/gauntlet"],
  },
  { title: "Explore", href: "/explore", paths: ["/explore"] },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const { pathname } = useRouter();

  return (
    <div className="flex min-h-full w-full flex-col bg-white text-slate-900">
      <header className="border-b border-slate-200">
        <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto] items-center gap-x-6 px-5 pt-3 sm:grid-cols-[auto_1fr_auto] sm:px-8 sm:py-3">
          <div className="col-start-1 row-start-1">
            <Logo />
          </div>
          <nav
            aria-label="Main"
            className="min-h-11 col-span-2 col-start-1 row-start-2 flex items-stretch gap-5 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:gap-6"
          >
            {items.map(({ title, href, paths }) => {
              const isActive = paths.some(
                (path) => pathname === path || pathname.startsWith(path + "/")
              );

              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={pathname === href ? "page" : undefined}
                  className={cn(
                    "flex items-center border-b-2 px-1 text-sm font-semibold transition-colors hover:text-slate-950",
                    isActive
                      ? "border-slate-900 text-slate-900"
                      : "border-transparent text-slate-600 hover:border-slate-300"
                  )}
                >
                  {title}
                </Link>
              );
            })}
          </nav>
          <div className="col-start-2 row-start-1 sm:col-start-3">
            <UserDropdown />
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
