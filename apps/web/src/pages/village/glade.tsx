import type { GetServerSideProps } from "next";

/** The glade experiment is retired. The game is the sandbox on /village. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/village", permanent: false },
});

export default function GladeRedirect() {
  return null;
}
