import type { GetServerSideProps } from "next";

/** Parties are created and joined from /games. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/games", permanent: false },
});

export default function PlayIndexRedirect() {
  return null;
}
