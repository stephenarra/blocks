import { useState } from "react";
import { KeyRound } from "lucide-react";

import { McpKeysDialog } from "@/components/shared/McpKeysDialog";
import { Button } from "@/lib/ui/button";
import { Input } from "@/lib/ui/input";
import { Label } from "@/lib/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { getMcpEndpointUrl } from "@/lib/wsUrl";

const BUTTON_TEXT = {
  default: "Copy link",
  success: "Link copied!",
};

const MCP_BUTTON_TEXT = {
  default: "Copy MCP URL",
  success: "MCP URL copied!",
};

export interface ShareButtonProps {
  roomId?: string;
  modelName?: string;
  isOwner?: boolean;
}

export default function ShareButton({
  roomId,
  modelName,
  isOwner = false,
}: ShareButtonProps) {
  const url = typeof window !== "undefined" ? window.location.href : "";
  const [buttonText, setButtonText] = useState(BUTTON_TEXT.default);
  const [mcpButtonText, setMcpButtonText] = useState(MCP_BUTTON_TEXT.default);
  const [keysOpen, setKeysOpen] = useState(false);

  const mcpUrl = roomId ? getMcpEndpointUrl(roomId) : null;

  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline">Share</Button>
        </PopoverTrigger>
        <PopoverContent sideOffset={10} className="space-y-4">
          <div>
            <Label htmlFor="share-room-url">Share Url</Label>
            <Input id="share-room-url" readOnly value={url} className="mt-1" />
            <Button
              variant="subtle"
              onClick={() => {
                navigator.clipboard.writeText(url);
                setButtonText(BUTTON_TEXT.success);
                setTimeout(() => {
                  setButtonText(BUTTON_TEXT.default);
                }, 2000);
              }}
              className="mt-3 w-full"
            >
              {buttonText}
            </Button>
          </div>

          {mcpUrl && (
            <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
              <Label htmlFor="share-mcp-url">Connect AI Agent (MCP)</Label>
              <Input
                id="share-mcp-url"
                readOnly
                value={mcpUrl}
                className="mt-1 font-mono text-xs"
              />
              <Button
                variant="subtle"
                onClick={() => {
                  navigator.clipboard.writeText(mcpUrl);
                  setMcpButtonText(MCP_BUTTON_TEXT.success);
                  setTimeout(() => {
                    setMcpButtonText(MCP_BUTTON_TEXT.default);
                  }, 2000);
                }}
                className="mt-2.5 w-full"
              >
                {mcpButtonText}
              </Button>

              {isOwner ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setKeysOpen(true)}
                  className="mt-2 w-full"
                >
                  <KeyRound className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Create / Manage AI Keys
                </Button>
              ) : (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Only the signed-in model owner can create edit keys.
                </p>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>

      {isOwner && (
        <McpKeysDialog
          open={keysOpen}
          onOpenChange={setKeysOpen}
          modelId={roomId}
          modelName={modelName}
        />
      )}
    </>
  );
}
