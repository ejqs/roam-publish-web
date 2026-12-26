"use client";

import { useEffect } from "react";
import { countryFrom, prepareEvent } from "@/lib/analytics";

let started = false;

/** The country roam.pub put on this page load's response (next.config.ts), or null. */
function readerCountry() {
  const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return countryFrom(nav?.serverTiming);
}

async function start(token: string, host: string) {
  const [{ default: posthog }] = await Promise.all([import("posthog-js"), import("posthog-js/dist/web-vitals")]);
  const country = readerCountry();
  posthog.init(token, {
    api_host: host,
    defaults: "2026-08-30",
    // No cookies or browser storage, and no profiles of people.
    cookieless_mode: "always",
    person_profiles: "never",
    // Page views and page speed only: clicks and recordings would carry what published pages say.
    capture_pageview: "history_change",
    capture_performance: { web_vitals: true, network_timing: false, web_vitals_attribution: false },
    autocapture: false,
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    // Nothing here uses flags, and settings changed in PostHog can't turn on more than the above.
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    before_send: (event) => prepareEvent(event, country),
  });
}

/** Site-wide analytics for the operator, loaded after the page so it never holds up reading. */
export function Analytics({ token, host }: { token: string; host: string }) {
  useEffect(() => {
    if (started) return;
    started = true;
    start(token, host).catch(() => {}); // Blocked or offline: the page works without it.
  }, [token, host]);
  return null;
}
