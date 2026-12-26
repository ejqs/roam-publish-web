import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { COUNTRY_TIMING } from "./src/lib/analytics";
import { datePages } from "./src/lib/last-updated";

/**
 * Signed-in and account pages can't be put in a frame, so another site can't trick someone into
 * clicking through them (clickjacking). Published pages, collections, Discover and feeds stay
 * embeddable, so people can iframe them into Roam, Notion or a blog.
 */
const UNFRAMEABLE = [
  "dashboard",
  "admin",
  "settings",
  "onboarding",
  "setup",
  "login",
  "signup",
  "forgot-password",
  "reset-password",
  "verify-email",
  "p",
].join("|");

const noFraming = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
];

const everywhere = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Production only: on localhost it would pin the browser to https for every port.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

/**
 * Hands the reader's country, which Cloudflare works out from their IP address, to the analytics
 * script (src/components/analytics.tsx). Server-Timing is a header a page can read about itself.
 */
const readerCountry = {
  source: "/:path*",
  has: [{ type: "header" as const, key: "cf-ipcountry", value: "(?<country>[A-Z]{2})" }],
  headers: [{ key: "Server-Timing", value: `${COUNTRY_TIMING};desc=":country"` }],
};

const nextConfig = async (phase: string): Promise<NextConfig> => ({
  poweredByHeader: false,
  // Dated only when building (or in dev): `next start` uses what the build baked in.
  env:
    phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER
      ? { LEGAL_UPDATED: await datePages() }
      : {},
  async headers() {
    return [
      { source: "/:path*", headers: everywhere },
      readerCountry,
      { source: `/:area(${UNFRAMEABLE})`, headers: noFraming },
      { source: `/:area(${UNFRAMEABLE})/:rest*`, headers: noFraming },
    ];
  },
});

export default nextConfig;
