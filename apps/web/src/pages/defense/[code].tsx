import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import { normalizeRoomCode } from "@blocks/core";

const DefenseArena = dynamic(
  () => import("@/components/defense/DefenseArena"),
  { ssr: false }
);

export default function DefenseRoomPage() {
  const router = useRouter();
  const rawCode =
    typeof router.query.code === "string" ? router.query.code : "";
  const code = normalizeRoomCode(rawCode);

  if (!router.isReady || !code) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-950 text-sm font-semibold text-slate-400">
        Loading defense arena…
      </div>
    );
  }

  return <DefenseArena code={code} />;
}
