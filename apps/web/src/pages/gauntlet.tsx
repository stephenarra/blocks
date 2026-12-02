import dynamic from "next/dynamic";
import Head from "next/head";
import { Loader2 } from "lucide-react";
import Layout from "@/components/home/Layout";

const GauntletWorkspace = dynamic(
  () => import("@/components/gauntlet/GauntletWorkspace"),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Loading Daily Physics Gauntlet"
        className="flex flex-1 items-center justify-center bg-slate-950 text-sky-200"
      >
        <Loader2 aria-hidden="true" className="mr-2 h-5 w-5 animate-spin" />
        Loading Daily Physics Gauntlet…
      </div>
    ),
  }
);

export default function GauntletPage() {
  return (
    <Layout>
      <Head>
        <title>Daily Physics Gauntlet — Blocks</title>
        <meta
          name="description"
          content="Build autonomous contraptions with visual sensors and wires, then duel today's seeded bracket in local 3D Rapier physics."
        />
      </Head>
      <GauntletWorkspace />
    </Layout>
  );
}
