import { createHash } from "node:crypto";
import { createRuntimeDataLoader } from "../src/lib/data/runtime-fetch";
import { lookupMapZip } from "../src/lib/geo/map-zip-request";
import assert from "node:assert/strict";
import { createApplicationResearchFetcher, applicationResearchSnapshot } from "../src/lib/research/application-research-fetch";
import { reportPublicDataFailure } from "../src/lib/ui/public-data-failure-reporting";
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
  reportPublicDataFailure("research-manifest"); // No policy result.
  await resolveGoogleAnalyticsDefault();
  for (const path of ["/report", "/admin/private", "/unknown"]) {
    location.pathname = path; reportPublicDataFailure("research-manifest");
  }
  location.pathname = "/research";
  location.hostname = "preview.vercel.app"; reportPublicDataFailure("research-manifest");
  location.hostname = "isitusa.com";
  for (const property of ["webdriver", "globalPrivacyControl"] as const) {
    browser[property] = true; reportPublicDataFailure("research-manifest"); browser[property] = false;
  }
  browser.doNotTrack = "1"; reportPublicDataFailure("research-manifest"); browser.doNotTrack = "0";
  browser.onLine = false; reportPublicDataFailure("research-manifest"); browser.onLine = true;
  values.set("isitusa.analytics-exclude.v1", "yes"); reportPublicDataFailure("research-manifest"); values.clear();
  values.set("isitusa.analytics-choice.v1", "no"); reportPublicDataFailure("research-manifest"); values.clear();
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
  const zip = "90210", submittedName = "Private test county";
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  const requestZip = (response: Response) => lookupMapZip(zip, new AbortController().signal, async () => response);
  const signals = () => sent.map(({ options }) => JSON.parse(String(options?.body).split("\n")[2]).tags.signal);
  await requestZip(json({ ok: false, message: "Invalid ZIP" }, 400));
  await requestZip(json({ ok: false, message: "No match" }, 404));
  await assert.rejects(requestZip(new Response("<html>not found", { status: 404 })));
  const valid = await requestZip(json({ ok: true, data: { countyName: submittedName, countyFips: "01001" } }));
  assert.deepEqual(valid, { ok: true, data: { countyName: submittedName, countyFips: "01001" } });
  const cancelled = new AbortController();
  await assert.rejects(lookupMapZip(zip, cancelled.signal, async () => { cancelled.abort(); return new Response("ignored"); }));
  assert.deepEqual(signals(), ["research-manifest"]);

  await assert.rejects(requestZip(json({ ok: true, data: { countyFips: "invalid" } })), /invalid result/);
  await assert.rejects(requestZip(new Response("{broken")));
  assert.deepEqual(signals(), ["research-manifest", "zip-response"]);
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(lookupMapZip(zip, new AbortController().signal, (_url, options) =>
      new Promise((_resolve, reject) => options?.signal?.addEventListener("abort", () => reject(options.signal?.reason))), 5));
  } finally { clearTimeout(keepAlive); }
  await requestZip(json({ ok: false, message: "Service error" }, 503));
  assert.deepEqual(signals(), ["research-manifest", "zip-response", "zip-service"]);

  const source = '{"valid":true}', digest = createHash("sha256").update(source).digest("hex");
  const asset = { url: "https://data.isitusa.com/app-data/sha256/" + digest + ".json", sha256: digest, bytes: source.length };
  let attempts = 0;
  const run = createRuntimeDataLoader(async (_url, init) => {
    attempts++;
    if (attempts === 1) return new Response("", { status: 503 });
    assert.equal(init?.cache, "reload"); return new Response(source);
  });
  await assert.rejects(run(asset), /503/);
  assert.deepEqual(await run(asset), { valid: true });
  await assert.rejects(createRuntimeDataLoader(async () => new Response("x".repeat(source.length)))(asset), /hash differs/);
  await assert.rejects(createRuntimeDataLoader(async () => new Response("x"))(asset), /byte count/);
  assert.deepEqual(signals(), ["research-manifest", "zip-response", "zip-service", "dataset-load", "dataset-integrity"]);
  for (const { options } of sent) {
    assert.equal(options?.referrerPolicy, "no-referrer");
    assert.equal(options?.credentials, "omit");
    assert.doesNotMatch(String(options?.body), /Private test county|01001|90210|Service error|invalid result\.|503|app-data\/|countyFips|searchParams/);
  }
  console.log("PASS: ZIP timeout, service errors, malformed responses, expired searches, valid results, 400/404, dataset retries and integrity, and privacy.");
  console.log("PASS: consent, private routes, origin, offline, staff, GPC/DNT, cancellation, deduplication and sanitized real manifest failure.");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
