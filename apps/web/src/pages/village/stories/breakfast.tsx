import type { GetServerSideProps } from "next";

/** Breakfast by the Brook is retired. The game is Play and Sandbox on /village. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/village", permanent: false },
});

export default function BreakfastRedirect() {
  return null;
}
