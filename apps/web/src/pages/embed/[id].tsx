import dynamic from "next/dynamic";
import Head from "next/head";
import { useRouter } from "next/router";
import { Loader2 } from "lucide-react";

import { api } from "@/utils/api";

const PlayablePostcard = dynamic(
  () => import("@/components/viewer/PlayablePostcard"),
  { ssr: false }
);

/**
 * Chromeless, full-bleed embeddable Playable 3D Postcard (/embed/[id]).
 * Drop into any portfolio, Notion page, or blog via <iframe>.
 */
export default function EmbedModelPage() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : "";
  const { data: model, isLoading } = api.model.get.useQuery(
    { id },
    { enabled: Boolean(id) }
  );

  return (
    <>
      <Head>
        <title>
          {model ? `${model.name} — Blocks Embed` : "Blocks Playable Embed"}
        </title>
      </Head>
      <div className="h-screen w-screen overflow-hidden bg-slate-950">
        {isLoading || !id ? (
          <div className="flex h-full w-full items-center justify-center text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : !model ? (
          <div className="flex h-full w-full items-center justify-center text-sm text-slate-300">
            Postcard not found.
          </div>
        ) : (
          <PlayablePostcard model={model} embedded={true} />
        )}
      </div>
    </>
  );
}
