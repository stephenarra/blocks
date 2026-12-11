"use client";

import * as Y from "yjs";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";
import { type Model } from "database";
import {
  Bot,
  ChevronLeft,
  CircleDot,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import {
  createStarterSandboxScene,
  getPartySandboxRoomId,
  LIVE_SANDBOX_NAME,
  encodeSceneState,
  encodeYDoc,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import Scene from "@/components/editor/Scene";
import { BuilderDock } from "@/components/layout/BuilderDock";
import { PartInspector } from "@/components/layout/PartInspector";
import { StudioDrawer } from "@/components/layout/StudioDrawer";
import { cn } from "@/lib/utils";
import {
  StoreProvider,
  useActions,
  useConnectionStatus,
  useLocalState,
  useStore,
  useUsers,
  useUndoStack,
} from "@/stores/editor/useStore";

const SANDBOX_DRAFT_KEY = "blocks:sandboxDraft";

const createStarterSandboxModel = (): Model => {
  let draft: string | null = null;
  try {
    draft = window.sessionStorage.getItem(SANDBOX_DRAFT_KEY);
  } catch {
    // The solo sandbox also works when browser storage is disabled.
  }
  return {
    id: "sandbox-local",
    name: LIVE_SANDBOX_NAME,
    data: draft ?? encodeSceneState(createStarterSandboxScene()),
    published: false,
    authorId: "local-sandbox",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
};

const SandboxInner = ({
  shared,
  partyBar,
}: {
  shared: boolean;
  partyBar?: React.ReactNode;
}) => {
  const router = useRouter();
  const { data: session, status: authStatus } = useSession();
  const createModel = api.model.create.useMutation();
  const utils = api.useContext();
  const { ydoc } = useStore();
  const connection = useConnectionStatus();
  const users = useUsers();
  const [shareStatus, setShareStatus] = useState("");

  const shareRoom = async () => {
    setShareStatus("");
    try {
      if (!shared) {
        const data = encodeYDoc(ydoc);
        if (!session?.user) {
          window.sessionStorage.setItem(SANDBOX_DRAFT_KEY, data);
          await signInApp({ callbackUrl: "/sandbox" });
          return;
        }

        const model = await createModel.mutateAsync({
          name: LIVE_SANDBOX_NAME,
          data,
        });
        utils.model.get.setData(
          { id: model.id },
          {
            ...model,
            author: {
              id: session.user.id,
              name: session.user.name ?? null,
              image: session.user.image ?? null,
            },
          }
        );
        const url = `/sandbox?room=${encodeURIComponent(model.id)}`;
        if (!(await router.replace(url))) return;
        window.sessionStorage.removeItem(SANDBOX_DRAFT_KEY);
        return;
      }

      await navigator.clipboard.writeText(window.location.href);
      setShareStatus("Link copied");
    } catch {
      setShareStatus(
        shared
          ? "Copy the room URL from your address bar."
          : "Couldn’t start the room. Try again."
      );
    }
  };

  const [studioOpen, setStudioOpen] = useState(false);
  const { executionMode, symmetry, workplaneY, buildDragStyle } =
    useLocalState();
  const {
    setExecutionMode,
    setUser,
    resetPhysics,
    triggerLiveDrop,
    undo,
    redo,
  } = useActions();
  const { undoStack, redoStack } = useUndoStack();
  const name = session?.user?.name || "Guest";

  useEffect(() => {
    setUser({ name });
  }, [name, setUser]);

  const isRunning = executionMode === "live";
  const hasActiveAdvancedSettings = Boolean(
    symmetry.x ||
      symmetry.z ||
      symmetry.radial4 ||
      workplaneY > 0 ||
      buildDragStyle !== "sculpt"
  );

  return (
    <div data-touch-chrome="" className="relative h-[100dvh] w-screen overflow-hidden bg-slate-100">
      <Scene />

      {/* Floating Top Bar: Back + Live Status + Pause/Play + Live Spawners */}
      <header className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-wrap items-center justify-between gap-2 px-3">
        {partyBar ? (
          <div className="pointer-events-auto w-full lg:w-auto">{partyBar}</div>
        ) : (
          <div className="bg-white/92 pointer-events-auto flex items-center gap-1.5 rounded-full border border-slate-200/90 p-1 pr-3 shadow-lg backdrop-blur-xl">
            <Link
              href="/games"
              aria-label="Back to games"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                isRunning ? "animate-pulse bg-amber-500" : "bg-slate-400"
              )}
            />
            <span className="text-xs font-bold text-slate-900 sm:text-sm">
              {LIVE_SANDBOX_NAME}
            </span>
          </div>
        )}

        {/* Center: Live Physics Transport + 1-Tap Spawners */}
        <div className="bg-white/92 pointer-events-auto flex items-center gap-1 rounded-full border border-slate-200/90 p-1 shadow-lg backdrop-blur-xl">
          <Button
            aria-label={isRunning ? "Pause physics" : "Resume live physics"}
            onClick={() => setExecutionMode(isRunning ? "edit" : "live")}
            className={cn(
              "shadow-xs inline-flex h-8 items-center gap-1.5 rounded-full border-none px-3.5 text-xs font-bold transition-all",
              isRunning
                ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                : "bg-slate-900 text-white hover:bg-slate-800"
            )}
          >
            {isRunning ? (
              <>
                <Pause
                  className="h-3.5 w-3.5 fill-current"
                  aria-hidden="true"
                />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Resume</span>
              </>
            )}
          </Button>

          {isRunning && (
            <>
              <Button
                aria-label="Drop a rolling marble"
                onClick={() => triggerLiveDrop("sphere")}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <CircleDot
                  className="h-3.5 w-3.5 text-orange-500"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Marble</span>
              </Button>
              <Button
                aria-label="Spawn a patrol bot"
                onClick={() => triggerLiveDrop("patrol_bot")}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Bot
                  className="h-3.5 w-3.5 text-emerald-600"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Bot</span>
              </Button>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-label="Reset live physics"
                      onClick={() => resetPhysics()}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                    />
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  Reset physics positions
                </TooltipContent>
              </Tooltip>
            </>
          )}
        </div>

        {/* Top-Right: Undo / Redo */}
        <div className="bg-white/92 pointer-events-auto flex items-center gap-0.5 rounded-full border border-slate-200/90 p-1 shadow-lg backdrop-blur-xl">
          <Button
            aria-label="Undo"
            disabled={!undoStack.length}
            onClick={undo}
            className="disabled:opacity-35 flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            aria-label="Redo"
            disabled={!redoStack.length}
            onClick={redo}
            className="disabled:opacity-35 flex h-8 w-8 items-center justify-center rounded-full border-none bg-transparent text-slate-700 hover:bg-slate-100"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {!partyBar && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center">
          <div className="pointer-events-auto flex max-w-[95vw] flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-2 py-1 text-xs text-slate-700 shadow-sm">
            {shared && (
              <span role="status">
                {connection === "connected"
                  ? `${Math.max(users.size, 1)} online`
                  : connection === "connecting"
                  ? "Connecting…"
                  : "Disconnected"}
              </span>
            )}
            <Button
              className="min-h-8 rounded-lg bg-slate-900 px-3 font-semibold text-white hover:bg-slate-800"
              disabled={!shared && authStatus === "loading"}
              onClick={shareRoom}
            >
              {shared
                ? "Copy room link"
                : session?.user
                ? "Start shared room"
                : "Sign in to share"}
            </Button>
            <span role="status">{shareStatus}</span>
          </div>
        </div>
      )}

      <PartInspector />
      <BuilderDock
        onOpenStudio={() => setStudioOpen(true)}
        hasActiveAdvancedSettings={hasActiveAdvancedSettings}
      />
      <StudioDrawer open={studioOpen} onOpenChange={setStudioOpen} />
    </div>
  );
};

export const SandboxWorkspace = () => {
  const router = useRouter();
  const room = typeof router.query.room === "string" ? router.query.room : "";
  const localModel = useMemo(createStarterSandboxModel, []);
  const {
    data: model,
    isError,
    isLoading,
  } = api.model.get.useQuery(
    { id: room },
    { enabled: router.isReady && Boolean(room), refetchOnWindowFocus: false }
  );

  if (!router.isReady || (room && isLoading)) {
    return (
      <p className="p-4" role="status">
        Opening sandbox…
      </p>
    );
  }
  if (room && !model) {
    return (
      <div className="space-y-2 p-4">
        <p>
          {isError
            ? "Couldn’t load this sandbox room."
            : "Sandbox room not found."}
        </p>
        <Link href="/sandbox" className="underline">
          Open a new sandbox
        </Link>
      </div>
    );
  }

  return (
    <StoreProvider
      key={room}
      model={model ?? localModel}
      sandbox
      offline={!room}
    >
      <SandboxInner shared={Boolean(room)} />
    </StoreProvider>
  );
};

export function PartySandboxWorkspace({
  code,
  offline,
  partyBar,
}: {
  code: string;
  offline: boolean;
  partyBar: React.ReactNode;
}) {
  const model = useMemo<Model>(() => {
    let data: string;
    if (offline) {
      data = encodeSceneState(createStarterSandboxScene());
    } else {
      const doc = new Y.Doc();
      data = encodeYDoc(doc);
      doc.destroy();
    }

    return {
      id: getPartySandboxRoomId(code),
      name: LIVE_SANDBOX_NAME,
      data,
      published: false,
      authorId: "",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }, [code, offline]);

  return (
    <StoreProvider model={model} sandbox offline={offline}>
      {offline ? (
        <SandboxInner shared={false} partyBar={partyBar} />
      ) : (
        <PartySandboxSync partyBar={partyBar} />
      )}
    </StoreProvider>
  );
}

function PartySandboxSync({ partyBar }: { partyBar: React.ReactNode }) {
  const { provider } = useStore();
  const [ready, setReady] = useState(provider.synced);

  useEffect(() => {
    const handleSync = (synced: boolean) => {
      if (synced) setReady(true);
    };
    provider.on("sync", handleSync);
    handleSync(provider.synced);
    return () => provider.off("sync", handleSync);
  }, [provider]);

  return ready ? (
    <SandboxInner shared partyBar={partyBar} />
  ) : (
    <div className="min-h-screen bg-slate-950 p-4 text-white">
      {partyBar}
      <p role="status" className="mt-4 text-sm">
        Connecting to Live Sandbox…
      </p>
    </div>
  );
}
