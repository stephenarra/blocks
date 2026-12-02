import Head from "next/head";
import { type AppType } from "next/app";
import { type Session } from "next-auth";
import { SessionProvider } from "next-auth/react";
import localFont from "next/font/local";
import { Inter } from "next/font/google";
import cx from "classnames";

import { api } from "../utils/api";
import "../styles/globals.css";
import { AuthGuard } from "@/components/shared/AuthGuard";
import { NextPage } from "next";
import { Analytics } from "@vercel/analytics/react";
import { OverlayHost } from "@ui-sdk/react/overlays";
import HealthCheck from "@/components/shared/HealthCheck";
import { TouchChrome } from "@/components/shared/TouchChrome";

export type NextApplicationPage<P = any, IP = P> = NextPage<P, IP> & {
  requireAuth?: boolean;
};

const sfPro = localFont({
  src: "../styles/SF-Pro-Display-Medium.otf",
  variable: "--font-sf",
});
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const MyApp: AppType<{ session: Session | null }> = (props) => {
  const {
    Component,
    pageProps: { session, ...pageProps },
  }: { Component: NextApplicationPage; pageProps: any } = props;

  return (
    <>
      <Head>
        <title>Blocks</title>
        <meta name="description" content="Build and play in 3D, solo or with friends." />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      <SessionProvider session={session}>
        <main className={cx(sfPro.variable, inter.variable, "h-full w-full")}>
          {/* if requireAuth property is present - protect the page */}
          {Component.requireAuth ? (
            <AuthGuard>
              <Component {...pageProps} />
            </AuthGuard>
          ) : (
            // public page
            <Component {...pageProps} />
          )}
        </main>
        <TouchChrome />
        <OverlayHost />
        <Analytics />
        <HealthCheck />
      </SessionProvider>
    </>
  );
};

export default api.withTRPC(MyApp);
