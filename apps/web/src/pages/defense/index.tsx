import type { GetServerSideProps } from "next";

/** Tower Defense is a game inside a party — start one from /games. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/games", permanent: false },
});

export default function DefenseIndexRedirect() {
  return null;
}
