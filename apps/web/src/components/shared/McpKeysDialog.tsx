import { useState, type FormEvent } from "react";
import { Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";

import { Button } from "@/lib/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";
import { Label } from "@/lib/ui/label";
import { getMcpEndpointUrl } from "@/lib/wsUrl";
import { api } from "@/utils/api";

export interface McpKeysDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelId?: string;
  modelName?: string;
}

type CopyField = "endpoint" | "token" | "json" | "cli";

export function McpKeysDialog({
  open,
  onOpenChange,
  modelId,
  modelName,
}: McpKeysDialogProps) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"scoped" | "account">(
    modelId ? "scoped" : "account"
  );
  const [expiresInDays, setExpiresInDays] = useState<string>("never");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [createdScopeModelId, setCreatedScopeModelId] = useState<
    string | undefined
  >(undefined);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  const utils = api.useContext();

  const {
    data: keys,
    isLoading,
    error: listError,
  } = api.mcpToken.list.useQuery(modelId ? { modelId } : undefined, {
    enabled: open,
  });

  const createKey = api.mcpToken.create.useMutation({
    onSuccess: (res) => {
      setCreatedSecret(res.token);
      setCreatedScopeModelId(res.record.modelId ?? undefined);
      setName("");
      void utils.mcpToken.list.invalidate();
    },
  });

  const revokeKey = api.mcpToken.revoke.useMutation({
    onSuccess: () => {
      void utils.mcpToken.list.invalidate();
    },
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setCreatedSecret(null);
      setCreatedScopeModelId(undefined);
      setCopiedField(null);
      createKey.reset();
    }
    onOpenChange(nextOpen);
  };

  const copyText = (field: CopyField, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => {
      setCopiedField((cur) => (cur === field ? null : cur));
    }, 2000);
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const targetModelId =
      modelId && scope === "scoped" ? modelId : undefined;
    const expiry =
      expiresInDays === "30" ? 30 : expiresInDays === "90" ? 90 : undefined;

    createKey.mutate({
      name: trimmed,
      ...(targetModelId ? { modelId: targetModelId } : {}),
      ...(expiry ? { expiresInDays: expiry } : {}),
    });
  };

  const endpointUrl = getMcpEndpointUrl(modelId) ?? "";
  const snippetUrl =
    getMcpEndpointUrl(createdScopeModelId ?? modelId) ??
    "http://localhost:4444/mcp";

  const mcpJsonSnippet = createdSecret
    ? JSON.stringify(
        {
          mcpServers: {
            blocks: {
              url: snippetUrl,
              headers: {
                Authorization: `Bearer ${createdSecret}`,
              },
            },
          },
        },
        null,
        2
      )
    : "";

  const claudeCliSnippet = createdSecret
    ? `claude mcp add --transport http blocks ${snippetUrl} --header "Authorization: Bearer ${createdSecret}"`
    : "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <span>AI Agent (MCP) Access Keys</span>
          </DialogTitle>
          <DialogDescription>
            Create revocable Bearer keys so AI tools like Cursor, Claude Code,
            or MCP Inspector can co-build in your Blocks account.
          </DialogDescription>
        </DialogHeader>

        {endpointUrl && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
            <Label htmlFor="mcp-endpoint-url" className="text-xs font-medium">
              {modelId ? "This room's MCP endpoint" : "Account MCP endpoint"}
            </Label>
            <div className="mt-1.5 flex items-center gap-2">
              <Input
                id="mcp-endpoint-url"
                readOnly
                value={endpointUrl}
                className="h-8 bg-white font-mono text-xs dark:bg-slate-900"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => copyText("endpoint", endpointUrl)}
              >
                {copiedField === "endpoint" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span className="ml-1.5">
                  {copiedField === "endpoint" ? "Copied" : "Copy"}
                </span>
              </Button>
            </div>
          </div>
        )}

        <form
          onSubmit={handleCreate}
          className="space-y-3 rounded-lg border border-slate-200 p-3.5 dark:border-slate-700"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="mcp-key-name" className="text-xs font-medium">
                Key label
              </Label>
              <Input
                id="mcp-key-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Cursor, Claude Code"
                maxLength={64}
                className="mt-1 h-9"
              />
            </div>

            <div>
              <Label htmlFor="mcp-key-expiry" className="text-xs font-medium">
                Expiration
              </Label>
              <select
                id="mcp-key-expiry"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                className="mt-1 flex h-9 w-full rounded-md border border-slate-300 bg-transparent px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400 dark:border-slate-700"
              >
                <option value="never">Never expires</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
              </select>
            </div>
          </div>

          {modelId && (
            <div>
              <Label className="text-xs font-medium">Scope</Label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScope("scoped")}
                  className={`rounded-md border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                    scope === "scoped"
                      ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  }`}
                >
                  This model only
                  {modelName ? ` (${modelName})` : ""}
                </button>
                <button
                  type="button"
                  onClick={() => setScope("account")}
                  className={`rounded-md border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                    scope === "account"
                      ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  }`}
                >
                  All my models
                </button>
              </div>
            </div>
          )}

          {createKey.error && (
            <p role="alert" className="text-xs text-rose-600">
              {createKey.error.message}
            </p>
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={createKey.isLoading || !name.trim()}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {createKey.isLoading ? "Creating..." : "Create Key"}
            </Button>
          </div>
        </form>

        {createdSecret && (
          <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-slate-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-slate-100">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold">
                  Key created — copy it now
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  For security, this secret will not be shown again once you
                  close this dialog.
                </p>
              </div>
            </div>

            <div>
              <Label className="text-[11px] font-medium">Bearer Token</Label>
              <div className="mt-1 flex items-center gap-2">
                <Input
                  readOnly
                  value={createdSecret}
                  className="h-8 bg-white font-mono text-xs dark:bg-slate-900"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyText("token", createdSecret)}
                >
                  {copiedField === "token" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1.5">
                    {copiedField === "token" ? "Copied" : "Copy token"}
                  </span>
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="subtle"
                onClick={() => copyText("json", mcpJsonSnippet)}
              >
                {copiedField === "json" ? (
                  <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                )}
                {copiedField === "json"
                  ? "Copied JSON config"
                  : "Copy Cursor / MCP JSON"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="subtle"
                onClick={() => copyText("cli", claudeCliSnippet)}
              >
                {copiedField === "cli" ? (
                  <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                )}
                {copiedField === "cli"
                  ? "Copied CLI command"
                  : "Copy Claude Code CLI"}
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Active Keys
          </h3>

          {listError && (
            <p role="alert" className="text-xs text-rose-600">
              Could not load keys.
            </p>
          )}

          {isLoading ? (
            <p className="text-xs text-slate-500">Loading keys…</p>
          ) : !keys || keys.length === 0 ? (
            <p className="text-xs text-slate-500">
              No MCP keys created yet. Create one above to connect an agent.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {keys.map((key) => {
                const isExpired =
                  key.expiresAt &&
                  new Date(key.expiresAt).getTime() <= Date.now();
                return (
                  <li
                    key={key.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {key.name}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {key.prefix}…
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          {key.modelId
                            ? `Room: ${key.model?.name ?? key.modelId}`
                            : "All my models"}
                        </span>
                        {isExpired && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
                            Expired
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {key.lastUsedAt
                          ? `Last used ${new Date(key.lastUsedAt).toLocaleDateString()}`
                          : "Never used"}
                        {key.expiresAt
                          ? ` · Expires ${new Date(key.expiresAt).toLocaleDateString()}`
                          : ""}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={revokeKey.isLoading}
                      onClick={() => revokeKey.mutate({ id: key.id })}
                      aria-label={`Revoke ${key.name}`}
                      className="shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      Revoke
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
