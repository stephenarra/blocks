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
            Make 3D models in Studio or play with friends.
          </p>
          <Link
            href="/dashboard"
            className={buttonVariants({ size: "lg", className: "mt-6" })}
          >
            Open Studio
          </Link>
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
