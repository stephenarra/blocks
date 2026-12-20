import Head from "next/head";
import { useRouter } from "next/router";
import { normalizeRoomCode } from "@blocks/core";
import PlayWorkspace from "@/components/play/PlayWorkspace";

export default function PlayRoomPage() {
  const router = useRouter();
  const raw = typeof router.query.code === "string" ? router.query.code : "";
  const code = normalizeRoomCode(raw);
  const initialMode =
    typeof router.query.mode === "string" ? router.query.mode : undefined;
  const solo = router.query.solo === "1";

  if (!router.isReady || !code) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Connecting to Party Room...
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Room {code} — Blocks Party</title>
      </Head>
      <PlayWorkspace code={code} initialMode={initialMode} solo={solo} />
    </>
  );
}
