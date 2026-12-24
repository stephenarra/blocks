import dynamic from "next/dynamic";
import Head from "next/head";
import { VillageLoading } from "@/village-engine/VillageLoading";

const VillageSandbox = dynamic(
  () => import("@/village-engine/VillageSandbox"),
  {
    ssr: false,
    loading: () => <VillageLoading />,
  }
);

export default function VillagePage() {
  return (
    <>
      <Head>
        <title>Village — A Living Watercolor Island</title>
        <meta
          name="description"
          content="Paint a small watercolor village by hand and watch a neighbor carry the bread home as the island settles and grows."
        />
        <style>{`html, body { background: #f4ead8; }`}</style>
      </Head>
      <VillageSandbox />
    </>
  );
}
