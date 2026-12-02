import assert from "node:assert/strict";
import { createApplicationResearchFetcher, applicationResearchSnapshot } from "../src/lib/research/application-research-fetch";
import { reportResearchFailure } from "../src/lib/ui/research-failure-reporting";
import { resolveGoogleAnalyticsDefault } from "../src/lib/ui/google-measurement";

async function main() {
  const values = new Map<string, string>();
  const sent: Array<{ endpoint: string; options?: RequestInit }> = [];
  const browser = { onLine: true, webdriver: false, doNotTrack: "0", globalPrivacyControl: false };
  const location = new URL("https://isitusa.com/research?zip=90210");
  for (const [key, value] of Object.entries({
    window: { setTimeout, clearTimeout }, location, navigator: browser,
    localStorage: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) },
  })) Object.defineProperty(globalThis, key, { value, configurable: true });
  globalThis.fetch = async (input, options) => {
    if (input === "/measurement/default") return new Response(null, { status: 204, headers: {
      "X-Isitusa-Measurement-Policy": "eligible", "X-Isitusa-Measurement-Defaults": "100",
    } });
    sent.push({ endpoint: String(input), options });
    return new Response(null, { status: 200 });
  };
  reportResearchFailure("research-manifest"); // No policy result.
  await resolveGoogleAnalyticsDefault();
  for (const path of ["/report", "/admin/private", "/unknown"]) {
    location.pathname = path; reportResearchFailure("research-manifest");
  }
  location.pathname = "/research";
  location.hostname = "preview.vercel.app"; reportResearchFailure("research-manifest");
  location.hostname = "isitusa.com";
  for (const property of ["webdriver", "globalPrivacyControl"] as const) {
    browser[property] = true; reportResearchFailure("research-manifest"); browser[property] = false;
  }
  browser.doNotTrack = "1"; reportResearchFailure("research-manifest"); browser.doNotTrack = "0";
  browser.onLine = false; reportResearchFailure("research-manifest"); browser.onLine = true;
  values.set("isitusa.analytics-exclude.v1", "yes"); reportResearchFailure("research-manifest"); values.clear();
  values.set("isitusa.analytics-choice.v1", "no"); reportResearchFailure("research-manifest"); values.clear();
  assert.equal(sent.length, 0);
  const load = createApplicationResearchFetcher(applicationResearchSnapshot, async () => new Response(null, { status: 503 }));
  await assert.rejects(load("map-index.json", { signal: AbortSignal.abort() }));
  assert.equal(sent.length, 0);
  await assert.rejects(load("AL/counties/01001.json"), /503/);
  await assert.rejects(load("AL/counties/01003.json"), /503/);
  assert.equal(sent.length, 1);
  const { endpoint, options } = sent[0];
  assert.equal(endpoint, "https://o4510917263032320.ingest.us.sentry.io/api/4512531776405504/envelope/");
  assert.equal(options?.credentials, "omit");
  assert.equal(options?.referrerPolicy, "no-referrer");
  const body = String(options?.body);
  assert.doesNotMatch(body, /01001|01003|90210|cookies?|research\?|\/research|AL\/|503|stacktrace|exception|breadcrumbs/i);
  const [envelope, item, event] = body.split("\n").map(line => JSON.parse(line));
  assert.equal(envelope.event_id, event.event_id);
  assert.equal(item.type, "event");
  assert.equal(event.tags.signal, "research-manifest");
  assert.deepEqual(Object.keys(event).filter(k => k !== "release").sort(),
    ["event_id","timestamp","platform","environment","level","message","fingerprint","tags"].sort());
  console.log("PASS: consent, private routes, origin, offline, staff, GPC/DNT, cancellation, deduplication and sanitized real manifest failure.");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
