import type { CaptureResult } from "posthog-js";

/** What components/analytics.tsx sends to PostHog, and what it leaves out. Safe on both sides. */

/** The Server-Timing entry next.config.ts fills with the reader's country. */
export const COUNTRY_TIMING = "country";

/** Query parameters worth keeping: where a visit came from. Others can hold tokens, searches or block ids. */
const KEEP_PARAM = /^(utm_[a-z]+|ref)$/;

/** Cloudflare's stand-ins for an unknown country (XX) and Tor (T1) aren't places. */
export function countryFrom(entries: readonly { name: string; description: string }[] | undefined): string | null {
  const code = entries?.find((e) => e.name === COUNTRY_TIMING)?.description.toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
}

/** A URL without its fragment, sign-in details, or any query parameter that isn't KEEP_PARAM. */
export function cleanUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return value;
  for (const key of [...url.searchParams.keys()]) if (!KEEP_PARAM.test(key)) url.searchParams.delete(key);
  url.hash = url.username = url.password = "";
  return url.toString();
}

const isUrl = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//.test(v);

function cleanProps(props: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    // Page titles are the author's words; the path is enough to tell pages apart.
    if (key === "title") continue;
    if (isUrl(value)) out[key] = cleanUrl(value);
    // Web vitals nest each metric's own event, with its own copy of the URL.
    else if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
      out[key] = cleanProps(value as Record<string, unknown>);
    else out[key] = value;
  }
  return out;
}

/**
 * The last step before an event is sent: cleans its URLs, drops the page title, and adds the
 * country. PostHog's cookie-free mode discards the IP address before it looks up a location, so
 * roam.pub supplies the country under the property PostHog's own lookup would have set.
 */
export function prepareEvent(event: CaptureResult | null, country: string | null): CaptureResult | null {
  if (!event) return null;
  const properties = cleanProps(event.properties);
  if (country) properties.$geoip_country_code = country;
  const cleaned: CaptureResult = { ...event, properties };
  if (event.$set) cleaned.$set = cleanProps(event.$set);
  if (event.$set_once) cleaned.$set_once = cleanProps(event.$set_once);
  return cleaned;
}
