import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Send, Sparkles, X } from "lucide-react";
import {
  parseVillageCommandBatch,
  type VillageCommand,
  type VillageDiagnostics,
  type VillageWorld,
} from "@blocks/core";
import { cn } from "@/lib/utils";

const INSPIRATIONS = [
  "Bridge the river",
  "Walled market square",
  "Hillside hamlet",
  "Plant a pine grove",
] as const;

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#c65d42]";

export interface VillageAIModalProps {
  open: boolean;
  world: VillageWorld;
  diagnostics: VillageDiagnostics;
  onApplyCommands: (commands: VillageCommand[]) => void;
  onClose: () => void;
}

export function VillageAIModal({
  open,
  world,
  diagnostics,
  onApplyCommands,
  onClose,
}: VillageAIModalProps) {
  const titleId = useId();
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const sendPrompt = async (raw: string) => {
    const prompt = raw.trim();
    if (!prompt || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/village/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, world }),
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => null)) as {
        reply?: unknown;
        commands?: unknown;
        error?: unknown;
      } | null;
      if (!mountedRef.current) return;
      if (!response.ok || !payload) {
        setError(
          typeof payload?.error === "string"
            ? payload.error
            : "The architect could not hear that. Try again."
        );
        return;
      }
      const batch = parseVillageCommandBatch(payload.commands ?? payload);
      if (!batch.ok) {
        setError("That sketch did not fit the island. Try a smaller idea.");
        return;
      }
      onApplyCommands(batch.commands);
      setReply(typeof payload.reply === "string" ? payload.reply.trim() : "");
      setDraft((current) => (current.trim() === prompt ? "" : current));
    } catch (caught) {
      if (!mountedRef.current) return;
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setError("The architect could not hear that. Try again.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <section
      role="dialog"
      aria-labelledby={titleId}
      className="w-[min(24rem,calc(100vw-1.5rem))] max-h-[min(28rem,calc(100dvh-16rem))] select-text overflow-y-auto overscroll-contain rounded-3xl border border-white/70 bg-[rgba(255,248,238,0.92)] p-3 text-[#3c342c] shadow-[0_18px_44px_rgba(72,52,32,0.16)] backdrop-blur-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 pt-2 pl-1">
          <h2 id={titleId} className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles aria-hidden className="h-4 w-4 text-[#c65d42]" strokeWidth={1.75} />
            AI Architect
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#6f6458]">
            {diagnostics.summary}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close architect"
          className={cn(
            "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#5c5146] hover:bg-white/70",
            FOCUS
          )}
        >
          <X aria-hidden className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {INSPIRATIONS.map((idea) => (
          <button
            key={idea}
            type="button"
            disabled={busy}
            onClick={() => void sendPrompt(idea)}
            className={cn(
              "min-h-11 rounded-2xl border border-[#eadfce] bg-white/65 px-3 py-2 text-left text-sm font-medium leading-tight text-[#3c342c] hover:bg-white disabled:opacity-50",
              FOCUS
            )}
          >
            {idea}
          </button>
        ))}
      </div>

      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void sendPrompt(draft);
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Ask for a bridge, a grove, a hamlet…"
          maxLength={800}
          disabled={busy}
          autoComplete="off"
          aria-label="Note for the architect"
          className={cn(
            "h-11 min-w-0 flex-1 select-text rounded-full border border-[#eadfce] bg-white/80 px-4 text-base text-[#3c342c] outline-none placeholder:text-[#a89886]",
            FOCUS
          )}
        />
        <button
          type="submit"
          disabled={busy || draft.trim().length === 0}
          className={cn(
            "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#c65d42] px-4 text-sm font-semibold text-white hover:bg-[#b45036] disabled:opacity-40",
            FOCUS
          )}
        >
          {busy ? (
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          ) : (
            <Send aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          )}
          Send
        </button>
      </form>

      {busy ? (
        <p className="mt-3 px-1 text-sm text-[#7a6e62]">Sketching the island…</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 px-1 text-sm text-[#a24b32]">
          {error}
        </p>
      ) : null}
      {reply && !busy ? (
        <p className="mt-3 rounded-2xl bg-white/75 px-3 py-2.5 text-sm leading-relaxed text-[#3c342c]">
          {reply}
        </p>
      ) : null}
    </section>
  );
}
