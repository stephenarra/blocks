import Image from "next/image";
import Link from "next/link";

import { buttonVariants } from "@/lib/ui/button";
import Layout from "@/components/home/Layout";

export default function Home() {
  return (
    <Layout>
      <section className="mx-auto grid w-full max-w-7xl items-center gap-8 px-5 py-12 sm:px-8 md:grid-cols-2 md:py-20">
        <div>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Build with Blocks
          </h1>
          <p className="mt-4 max-w-md text-lg text-slate-600">
            Shape a sunlit village diorama by hand, then share a link so friends
            can co-build the same island.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/village" className={buttonVariants({ size: "lg" })}>
              Play Village
            </Link>
            <Link
              href="/dashboard"
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              Block Studio
            </Link>
          </div>
        </div>
        <Image
          src="/image1.png"
          height={250}
          width={250}
          alt=""
          priority
          className="max-w-64 mx-auto w-full"
        />
      </section>
    </Layout>
  );
}
