import { signIn } from "next-auth/react";

export const isDevAuthEnabled = process.env.NODE_ENV === "development";

export interface DevPersona {
  email: string;
  name: string;
}

export const DEV_PERSONAS: readonly DevPersona[] = [
  { email: "dev@blocks.local", name: "Local Builder" },
  { email: "builder2@blocks.local", name: "Builder Two" },
] as const;

export async function signInApp(options?: {
  callbackUrl?: string;
  devUser?: DevPersona;
}): Promise<void> {
  if (isDevAuthEnabled) {
    const persona = options?.devUser ?? DEV_PERSONAS[0];
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(persona),
    });
    if (!res.ok) {
      throw new Error(`Dev login failed (${res.status})`);
    }
    if (options?.callbackUrl) {
      window.location.assign(options.callbackUrl);
    } else {
      window.location.reload();
    }
    return;
  }

  await signIn(
    "google",
    options?.callbackUrl ? { callbackUrl: options.callbackUrl } : undefined
  );
}
