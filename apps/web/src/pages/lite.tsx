import type { NextPage } from "next";
import Head from "next/head";
import dynamic from "next/dynamic";

const LiteWorkspace = dynamic(
  () =>
    import("@/components/lite/LiteWorkspace").then((mod) => mod.LiteWorkspace),
  { ssr: false }
);

const LitePage: NextPage = () => {
  return (
    <>
      <Head>
        <title>Studio Lite — 3D Proving Ground | Blocks</title>
        <meta
          name="description"
          content="Snap together a 3D contraption in seconds and test it in real 3D physics trials."
        />
      </Head>
      <LiteWorkspace />
    </>
  );
};

export default LitePage;
