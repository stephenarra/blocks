import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/lib/ui/dropdown-menu";
import { Button } from "@/lib/ui/button";
import { signOut, useSession } from "next-auth/react";
import { Avatar, AvatarFallback, AvatarImage } from "@/lib/ui/avatar";
import { DEV_PERSONAS, isDevAuthEnabled, signInApp } from "@/lib/auth-client";

export function UserDropdown() {
  const { data: sessionData } = useSession();

  if (!sessionData) {
    return (
      <Button variant="outline" onClick={() => void signInApp()}>
        Sign in
      </Button>
    );
  }

  const user = sessionData.user;
  const otherDevPersona = isDevAuthEnabled
    ? DEV_PERSONAS.find((p) => p.email !== user.email)
    : undefined;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Account" data-testid="user-dropdown">
        <Avatar className="h-8 w-8">
          <AvatarImage src={user.image || undefined} />
          <AvatarFallback>{user.name?.charAt(0)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent sideOffset={14}>
        {otherDevPersona && (
          <DropdownMenuItem
            onClick={() => void signInApp({ devUser: otherDevPersona })}
          >
            Switch to {otherDevPersona.name}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => signOut()}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
