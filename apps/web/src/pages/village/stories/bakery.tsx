import type { GetServerSideProps } from "next";

/** The Bakery Choice is retired. The game is Play and Sandbox on /village. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/village", permanent: false },
});

export default function BakeryRedirect() {
  return null;
}
