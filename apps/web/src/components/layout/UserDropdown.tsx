import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { useActions } from "@/stores/editor/useStore";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/lib/ui/dropdown-menu";
import { Button } from "@/lib/ui/button";
import { signOut, useSession } from "next-auth/react";
import { Avatar, AvatarFallback, AvatarImage } from "@/lib/ui/avatar";
import { signInApp } from "@/lib/auth-client";
import { McpKeysDialog } from "@/components/shared/McpKeysDialog";

export function UserDropdown() {
  const { data: sessionData } = useSession();
  const [mcpKeysOpen, setMcpKeysOpen] = useState(false);
  const { setUser } = useActions();

  // sync session to websocket presence, should be moved.
  useEffect(() => {
    setUser({ name: sessionData?.user.name || "unknown" });
  }, [setUser, sessionData]);

  if (!sessionData) {
    return (
      <Button variant="outline" onClick={() => void signInApp()}>
        Login
      </Button>
    );
  }
  const user = sessionData.user;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger data-testid="user-dropdown">
          <Avatar>
            <AvatarImage src={user.image || undefined} />
            <AvatarFallback>{user.name?.charAt(0)}</AvatarFallback>
          </Avatar>
        </DropdownMenuTrigger>
        <DropdownMenuContent sideOffset={14}>
          <DropdownMenuItem onClick={() => setMcpKeysOpen(true)}>
            <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
            AI / MCP Keys
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => signOut()}>Log out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <McpKeysDialog open={mcpKeysOpen} onOpenChange={setMcpKeysOpen} />
    </>
  );
}
