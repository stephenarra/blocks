import dynamic from "next/dynamic";
import { useEffect } from "react";
import { createEmptyEncodedDocument } from "@blocks/core";
import { PerfHudOverlay } from "@/components/editor/PerfHud";
import { StoreProvider, useActions } from "@/stores/editor/useStore";

const Scene = dynamic(() => import("@/components/editor/Scene"), { ssr: false });

function PerfScene() {
  const { setShowPerfHud, setExecutionMode } = useActions();
  useEffect(() => {
    setShowPerfHud(true);
    setExecutionMode("edit", { broadcast: false });
  }, [setExecutionMode, setShowPerfHud]);
  return <div className="relative h-full w-full"><Scene /><PerfHudOverlay /></div>;
}

const model = {
  id: "editor-perf",
  name: "Editor performance",
  data: createEmptyEncodedDocument(),
  published: false,
  authorId: "local",
  createdAt: new Date(),
  updatedAt: new Date(),
};

export default function EditorPerf() {
  return <StoreProvider model={model} offline><PerfScene /></StoreProvider>;
}
