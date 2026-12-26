import { describe, expect, test } from "bun:test";
import type { CaptureResult } from "posthog-js";
import { cleanUrl, countryFrom, prepareEvent } from "@/lib/analytics";

const event = (properties: Record<string, unknown>) =>
  ({ uuid: "u", event: "$pageview", properties }) as unknown as CaptureResult;

describe("countryFrom", () => {
  test("reads the country entry", () => {
    expect(countryFrom([{ name: "cache", description: "hit" }, { name: "country", description: "PH" }])).toBe("PH");
  });
  test("nothing for a missing, unknown or Tor country", () => {
    expect(countryFrom(undefined)).toBeNull();
    expect(countryFrom([])).toBeNull();
    for (const description of ["", "XX", "T1", ":country"]) expect(countryFrom([{ name: "country", description }])).toBeNull();
  });
});

describe("cleanUrl", () => {
  test("keeps the path and where the visit came from", () => {
    expect(cleanUrl("https://roam.pub/notes/abc/x?utm_source=news&ref=y")).toBe("https://roam.pub/notes/abc/x?utm_source=news&ref=y");
  });
  test("drops tokens, searches, fragments and sign-in details", () => {
    expect(cleanUrl("https://a:b@roam.pub/reset-password?token=secret&q=private#key")).toBe("https://roam.pub/reset-password");
  });
  test("leaves anything that isn't a web address alone", () => {
    expect(cleanUrl("$direct")).toBe("$direct");
  });
});

describe("prepareEvent", () => {
  test("adds the country, drops the title and cleans nested URLs", () => {
    const out = prepareEvent(
      event({
        title: "Private title",
        $current_url: "https://roam.pub/a/b?token=secret",
        $web_vitals_LCP_event: { $current_url: "https://roam.pub/a/b?token=secret", value: 12 },
        $viewport_width: 800,
      }),
      "PH",
    )!;
    expect(out.properties).toEqual({
      $current_url: "https://roam.pub/a/b",
      $web_vitals_LCP_event: { $current_url: "https://roam.pub/a/b", value: 12 },
      $viewport_width: 800,
      $geoip_country_code: "PH",
    });
  });
  test("cleans the first-visit properties too", () => {
    const out = prepareEvent({ ...event({}), $set_once: { $initial_current_url: "https://roam.pub/?token=secret" } }, null)!;
    expect(out.$set_once).toEqual({ $initial_current_url: "https://roam.pub/" });
    expect("$geoip_country_code" in out.properties).toBe(false);
  });
  test("passes a dropped event through", () => expect(prepareEvent(null, "PH")).toBeNull());
});
