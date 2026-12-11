import dynamic from "next/dynamic";
import Head from "next/head";
import { useRouter } from "next/router";
import { VillageLoading } from "@/components/village/VillageLoading";

const VillageExperience = dynamic(
  () => import("@/components/village/VillageExperience"),
  {
    ssr: false,
    loading: () => <VillageLoading />,
  }
);

export default function VillageRoomPage() {
  const router = useRouter();
  const roomId = typeof router.query.roomId === "string" ? router.query.roomId : null;

  return (
    <>
      <Head>
        <title>Village — Cozy Diorama</title>
        <meta
          name="description"
          content="Shape a sunlit village diorama by hand, then share a link so friends can co-build the same island."
        />
      </Head>
      {router.isReady && roomId ? (
        <VillageExperience roomId={roomId} />
      ) : (
        <VillageLoading />
      )}
    </>
  );
}
