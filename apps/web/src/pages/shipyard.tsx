import dynamic from "next/dynamic";
import Head from "next/head";
import type { NextPage } from "next";

const ShipyardWorkspace = dynamic(
  () =>
    import("@/components/shipyard/ShipyardWorkspace").then(
      (mod) => mod.ShipyardWorkspace
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-screen w-screen items-center justify-center bg-[#060913] text-sm font-semibold text-sky-300">
        Booting Shipyard...
      </div>
    ),
  }
);

const ShipyardPage: NextPage = () => {
  return (
    <>
      <Head>
        <title>Shipyard — Blocks</title>
        <meta
          name="description"
          content="Snap together a 3D rocket ship from functional parts and launch it into the asteroid belt."
        />
      </Head>
      <ShipyardWorkspace />
    </>
  );
};

export default ShipyardPage;
