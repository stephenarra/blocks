// @ts-check

/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation.
 * This is especially useful for Docker builds.
 */
(async () => {
  !process.env.SKIP_ENV_VALIDATION && (await import("./src/env.mjs"));
})()

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  images: {
    domains: ["lh3.googleusercontent.com"],
  },

  async redirects() {
    return [
      { source: "/lite", destination: "/workshop", permanent: true },
      { source: "/shipyard", destination: "/workshop?mode=spaceflight", permanent: true },
    ];
  },

  transpilePackages: ["database", "@blocks/core"],
  
  /** We already do linting and typechecking as separate tasks in CI */
  eslint: { ignoreDuringBuilds: !!process.env.CI },
  typescript: { ignoreBuildErrors: !!process.env.CI },

  /**
   * If you have the "experimental: { appDir: true }" setting enabled, then you
   * must comment the below `i18n` config out.
   *
   * @see https://github.com/vercel/next.js/issues/41980
   */
  i18n: {
    locales: ["en"],
    defaultLocale: "en",
  },
};
export default config;
