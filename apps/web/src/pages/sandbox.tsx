import dynamic from "next/dynamic";
import Head from "next/head";

const SandboxWorkspace = dynamic(
  () =>
    import("@/components/sandbox/SandboxWorkspace").then(
      (m) => m.SandboxWorkspace
    ),
  { ssr: false }
);

export default function SandboxPage() {
  return (
    <>
      <Head>
        <title>Blocks — Live Sandbox</title>
        <meta
          name="description"
          content="Build, stack, and drop contraptions directly inside a live 3D physics world."
        />
      </Head>
      <SandboxWorkspace />
    </>
  );
}
