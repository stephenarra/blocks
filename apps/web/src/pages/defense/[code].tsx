import type { GetServerSideProps } from "next";
import { normalizeRoomCode, TOWER_DEFENSE_MODE_ID } from "@blocks/core";

/** Legacy Tower Defense links open the party with Tower Defense selected. */
export const getServerSideProps: GetServerSideProps = async ({ params }) => {
  const raw = typeof params?.code === "string" ? params.code : "";
  const code = normalizeRoomCode(raw);
  return {
    redirect: {
      destination: code
        ? `/play/${code}?mode=${TOWER_DEFENSE_MODE_ID}`
        : "/games",
      permanent: false,
    },
  };
};

export default function DefenseRoomRedirect() {
  return null;
}
