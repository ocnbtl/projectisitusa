// The optional SDK gets a best-effort, one-shot transport. Failed telemetry is
// intentionally discarded, never retried after a later privacy withdrawal.
type Kind = "replay" | "heatmaps";
type SnapshotDispatch = { body: string; complete: (ok: boolean) => void };
type Gates = Record<Kind, () => boolean> & {token?:string; snapshot?: (event: unknown) => SnapshotDispatch | null; aggregate?: () => boolean; aggregateEvents?:readonly string[]};
const generation = { replay: 0, heatmaps: 0 };
let recordingBoundary = Date.now();
export function replayStart() { return recordingBoundary; }
export function replayGeneration() { return generation.replay; }
const active = new Map<AbortController, Kind>();
let installed = false;
let gates: Gates;
// Optional area estimates are one-shot pageviews, never SDK captures. Send the
// already-validated string directly, without waiting for the SDK body decoder.
let directFetch: typeof fetch | undefined;
const areaRequests = new Set<AbortController>();
export function abortAreaRequests() {
  for (const request of areaRequests) request.abort();
  areaRequests.clear();
}
export function sendAreaPageview(body: string, stillAllowed: () => boolean) {
  const request = new AbortController();
  areaRequests.add(request);
  const timer = setTimeout(() => request.abort(), 10000);
  const done = () => { clearTimeout(timer); areaRequests.delete(request); };
  try {
    const send = directFetch ?? window.fetch.bind(window);
    if (!stillAllowed() || request.signal.aborted) { done(); return; }
    void send("https://us.i.posthog.com/i/v0/e/", {
      method: "POST", body, headers: { "Content-Type": "text/plain" },
      signal: request.signal, keepalive: false, credentials: "omit",
      referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
    }).then(done, done);
  } catch { done(); }
}
export function abortOptionalRequests(kind?: Kind) {
  // Invalidate requests that haven't finished reading their body yet as well
  // as in-flight sends. An immediate restart must not revive earlier work.
  if (!kind || kind === "replay") {
    generation.replay++;
    recordingBoundary = Date.now() + 1;
  }
  if (!kind || kind === "heatmaps") generation.heatmaps++;
  for (const [controller, feature] of active) {
    if (!kind || feature === kind) { controller.abort(); active.delete(controller); }
  }
}
const acknowledge = () => new Response('{"status":1}', {status:200, headers:{"Content-Type":"application/json"}});
function vendor(url: string) {
  try { const parsed=new URL(url, location.href); return parsed.origin === "https://us.i.posthog.com"; }
  catch { return false; }
}
async function textBody(body: BodyInit | null | undefined): Promise<string> {
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Blob) return body.text();
  return "";
}
export function installOptionalTransport(checks: Gates) {
  gates = checks;
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  const original = window.fetch.bind(window);
  directFetch = original;
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!vendor(url) || method !== "POST") return original(input, init);
    const started = { ...generation };
    // The site's existing hand-written aggregate sender is separate from the SDK.
    // It validates its own closed event/property schema and current site choice.
    let raw: unknown;
    let plain = true;
    try {
      const body = await textBody(init?.body);
      try { raw=JSON.parse(body); }
      catch {
        plain = false;
        const encoded=new URLSearchParams(body).get("data");
        if (!encoded) return acknowledge();
        try {raw=JSON.parse(encoded);} catch {raw=JSON.parse(atob(encoded));}
      }
    } catch { return acknowledge(); }
    // Pinned SDK1.438.7 uses {api_key,batch,sent_at} for timestamp-mode batch.
    // Classify its events, never mistake the public ingestion key for a feature.
    if (raw && typeof raw === "object" && "api_key" in raw && !("batch" in raw)) {
      const record=raw as Record<string,unknown>;
      const aggregate=Object.keys(record).sort().join(",")==="api_key,distinct_id,event,properties,timestamp"
        && record.api_key===gates.token && typeof record.event==="string"
        && (record.properties as Record<string, unknown> | undefined)?.$geoip_disable === true
        && !Object.hasOwn(record.properties as object, "isitusa_area_request_version")
        && gates.aggregateEvents?.includes(record.event);
      return aggregate && gates.aggregate?.() && new URL(url,location.href).pathname === "/i/v0/e/"
        ? original(input,init) : acknowledge();
    }
    let payload=raw;
    if (raw && typeof raw === "object" && "batch" in raw) {
      const envelope=raw as Record<string,unknown>;
      if (Object.keys(envelope).sort().join(",")!=="api_key,batch,sent_at" || envelope.api_key!==gates.token || !Array.isArray(envelope.batch)) return acknowledge();
      payload=envelope.batch;
    }
    const events = Array.isArray(payload) ? payload : [payload];
    if (!events.length || events.length > 100) return acknowledge();
    let kind: Kind | undefined;
    for (const event of events) {
      if (!event || typeof event !== "object" || !event.properties || typeof event.properties !== "object") return acknowledge();
      const next = event.event === "$snapshot" ? "replay" : event.event === "$$heatmap" ? "heatmaps" : undefined;
      if (!next || (kind && kind !== next) || !gates[next]()) return acknowledge();
      if (started[next] !== generation[next]) return acknowledge();
      kind=next;
    }
    if (!kind || !gates[kind]() || started[kind] !== generation[kind]) return acknowledge();
    // SDK 1.438.7 sends a single plain JSON recording envelope via /s/.
    // Do not reinterpret alternate formats or partially validate a batch.
    let dispatch: SnapshotDispatch | null | undefined;
    const prior=init?.signal || (input instanceof Request ? input.signal : undefined);
    if (prior?.aborted) return acknowledge();
    if (kind === "replay") {
      if (!plain || payload !== raw || Array.isArray(raw) || new URL(url, location.href).pathname !== "/s/") return acknowledge();
      dispatch = gates.snapshot?.(raw);
      if (!dispatch || started.replay !== generation.replay || !gates.replay()) return acknowledge();
      input = "https://us.i.posthog.com/s/";
      init = { method: "POST", body: dispatch.body, headers: { "Content-Type": "application/json" },
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" };
    }
    const controller=new AbortController();
    active.set(controller,kind);
    const cancel=()=>controller.abort();
    if (prior?.aborted) controller.abort();
    else prior?.addEventListener("abort",cancel,{once:true});
    const timeout=setTimeout(()=>controller.abort(),10000);
    let ok = false;
    try {
      // No keepalive: pagehide cancels instead of leaking a queued unload send.
      const response = await original(input,{...init,signal:controller.signal,keepalive:false});
      ok = response.ok && !controller.signal.aborted;
    } catch { /* Network failure and withdrawal both discard optional data. */ }
    finally {
      clearTimeout(timeout);active.delete(controller);prior?.removeEventListener("abort",cancel);
      dispatch?.complete(ok);
    }
    // Local acknowledgement suppresses the SDK retry queue, not a delivery claim.
    return acknowledge();
  };
  // The SDK may prefer beacon at pagehide. Never permit an unabortable SDK send.
  if (typeof navigator.sendBeacon === "function") {
    const beacon=navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon=(url,data)=>vendor(String(url)) ? true : beacon(url,data);
  }
}
