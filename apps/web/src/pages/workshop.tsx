import type { NextPage } from "next";
import dynamic from "next/dynamic";
import Head from "next/head";
import { useRouter } from "next/router";
import { WorkshopDraftProvider } from "@/components/workshop/WorkshopDrafts";

function WorkshopLoading() {
  return (
    <div role="status" className="flex h-[100dvh] items-center justify-center bg-slate-950 text-sm font-semibold text-sky-200">
      Loading Workshop…
    </div>
  );
}

const LiteWorkspace = dynamic(
  () => import("@/components/lite/LiteWorkspace").then((mod) => mod.LiteWorkspace),
  { ssr: false, loading: WorkshopLoading }
);

const ShipyardWorkspace = dynamic(
  () => import("@/components/shipyard/ShipyardWorkspace").then((mod) => mod.ShipyardWorkspace),
  { ssr: false, loading: WorkshopLoading }
);

const WorkshopPage: NextPage = () => {
  const router = useRouter();

  return (
    <>
      <Head>
        <title>Workshop — Blocks</title>
        <meta name="description" content="Build contraptions for 3D physics trials and ships for asteroid flight in one workshop." />
      </Head>
      <WorkshopDraftProvider>
        {!router.isReady ? (
          <WorkshopLoading />
        ) : router.query.mode === "shipyard" ? (
          <ShipyardWorkspace />
        ) : (
          <LiteWorkspace initialSpaceflight={router.query.mode === "spaceflight"} />
        )}
      </WorkshopDraftProvider>
    </>
  );
};

export default WorkshopPage;
