import type { GetServerSideProps } from "next";

/** Live Sandbox is a game inside a party — start one from /games. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/games", permanent: false },
});

export default function SandboxRedirect() {
  return null;
}
