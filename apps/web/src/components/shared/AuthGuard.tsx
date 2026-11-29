import type React from "react";
import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { signInApp } from "@/lib/auth-client";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const triggeredRef = useRef(false);

  useEffect(() => {
    if (status === "unauthenticated" && !triggeredRef.current) {
      triggeredRef.current = true;
      void signInApp();
    }
  }, [status]);

  /* show loading indicator while the auth provider is still initializing */
  if (status === "loading") {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  // if auth initialized with a valid user show protected page
  if (status === "authenticated") {
    return <>{children}</>;
  }

  /* otherwise don't return anything, will do a redirect from useEffect */
  return null;
}
