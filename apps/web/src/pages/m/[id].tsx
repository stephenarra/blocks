import dynamic from "next/dynamic";
import Head from "next/head";
import { useRouter } from "next/router";
import { Loader2 } from "lucide-react";

import { api } from "@/utils/api";
import Layout from "@/components/home/Layout";

const PlayablePostcard = dynamic(
  () => import("@/components/viewer/PlayablePostcard"),
  { ssr: false }
);

export default function Model() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : "";
  const { data: model, isLoading } = api.model.get.useQuery(
    { id },
    { enabled: Boolean(id) }
  );

  return (
    <Layout>
      <Head>
        <title>{model ? `${model.name} — Blocks Postcard` : "Blocks Postcard"}</title>
      </Head>
      <div className="flex w-full flex-1 flex-col">
        {isLoading || !id ? (
          <div role="status" aria-label="Loading model" className="flex w-full flex-1 items-center justify-center bg-slate-950 text-slate-400">
            <Loader2 aria-hidden="true" className="h-7 w-7 animate-spin" />
          </div>
        ) : !model ? (
          <div className="flex w-full flex-1 items-center justify-center bg-slate-950 text-slate-300">
            Model not found.
          </div>
        ) : (
          <PlayablePostcard model={model} />
        )}
      </div>
    </Layout>
  );
}
