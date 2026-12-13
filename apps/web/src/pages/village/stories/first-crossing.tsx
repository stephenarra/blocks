import dynamic from "next/dynamic";
import Head from "next/head";
import { VillageLoading } from "@/components/village/VillageLoading";

const FirstCrossing = dynamic(
  () => import("@/components/village/crossing/FirstCrossing"),
  {
    ssr: false,
    loading: () => <VillageLoading />,
  }
);

export default function CrossingPage() {
  return (
    <>
      <Head>
        <title>The First Crossing · Village</title>
      </Head>
      <FirstCrossing />
    </>
  );
}
