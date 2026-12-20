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
        <title>Village — A Living Storybook</title>
        <meta
          name="description"
          content="Paint a small watercolor village by hand, watch a neighbor carry the bread home, and share a link so friends can build the same island."
        />
      </Head>
      <VillageSandbox />
    </>
  );
}
