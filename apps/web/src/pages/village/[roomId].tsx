import type { GetServerSideProps } from "next";

/** Shared village rooms are not available yet. Keep old links pointed at /village. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/village", permanent: false },
});

export default function VillageRoomRedirect() {
  return null;
}
