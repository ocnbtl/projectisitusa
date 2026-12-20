import { abortOptionalRequests, installOptionalTransport, replayGeneration, replayStart } from "./capture-transport";
import { cleanHeatmap, type CaptureEvent } from "./heatmap-privacy";
import { maskReplayText } from "./replay-public-text";
import { readingBlocks, readingFrames, readingRoute, watchReading } from "./replay-reading";
import { ANALYTICS_TOKEN, EVENTS, analyticsChoice, currentRecordingView, publicCaptureRouteAllowed, replayRouteAllowed, newSessionId, replayChoice, heatmapChoice, watchPublicView, recordingDeadline, recordingRevision, prepareRecordingChoice } from "./telemetry";

export { replayRouteAllowed };
export function replayAllowed():boolean {return publicCaptureRouteAllowed() && replayChoice();}
export function heatmapRouteAllowed(path:string):boolean {return ["/about","/brand","/approach"].includes(path);}
export function heatmapAllowed():boolean {return publicCaptureRouteAllowed() && heatmapRouteAllowed(location.pathname) && heatmapChoice();}

type ReplayClient = {
  get_distinct_id?(): string;
  get_session_id?(): string;
  onSessionId?(callback:(session:string, windowId:string)=>void):void;
  set_config(options:Record<string,unknown>):void;
  get_property?(name:string):unknown;
  on?(name:string,callback:(result:{ok?:boolean;config?:{heatmaps?:unknown}})=>void):unknown;
  startSessionRecording(): void;
  stopSessionRecording(): void;
  opt_in_capturing(options?: Record<string, unknown>): void;
  opt_out_capturing(options?: Record<string, unknown>): void;
};
type ReplayWindow = Window & { posthog?: ReplayClient | (unknown[] & { _i: unknown[]; __SV: number; people: unknown[] }) };
let client: ReplayClient | undefined;
let loading: Promise<void> | undefined;
let permitted = false, heatmapsPermitted = false;
let replayPage = "", recordingSession = "", recordingWindow = "";
type CaptureScope = {
  generation: number; started: number; page: string; revision: string;
  choice: ReturnType<typeof analyticsChoice>; view: ReturnType<typeof currentRecordingView>;
  sdk: string; sdkSession: string; sdkWindow: string; windowAlias: string;
  hasDocument: boolean; sequence: number;
};
let scope: CaptureScope | undefined;
let expiryTimer: number | undefined;
const issued = new Map<string, { scope: CaptureScope; serialized: string; at: number }>();
const recent = new Set<string>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function invalidate() {
  window.clearTimeout(expiryTimer);
  scope = undefined;
  issued.clear();
  abortOptionalRequests("replay");
}
function expireWhenInactive(s: CaptureScope) {
  if (scope !== s || !s.view) return;
  if (!validScope(s)) {
    invalidate();
    client?.stopSessionRecording();
    return;
  }
  expiryTimer = window.setTimeout(() => expireWhenInactive(s), Math.max(1, recordingDeadline() - Date.now()));
}
function validScope(s: CaptureScope) {
  return s === scope && s.generation === replayGeneration() && permitted && replayAllowed()
    && s.page === replayPage && replayPage === location.href && analyticsChoice() === s.choice && recordingRevision() === s.revision
    && s.view === currentRecordingView() && s.sdk === client?.get_distinct_id?.()
    && s.sdkSession === recordingSession && s.sdkWindow === recordingWindow;
}
// Keep the original memory-only SDK triple as the independent guard. A
// later choice or a new visit must never upgrade earlier or ambiguous frames.
function currentFrame(props: Record<string, unknown>): boolean {
  if (!scope || !props || !validScope(scope)) return false;
  if (props.$current_url !== undefined && props.$current_url !== replayPage) return false;
  if ((props.$url !== undefined && props.$url !== replayPage) ||
      (props.$host !== undefined && props.$host !== location.hostname) ||
      (props.$snapshot_host !== undefined && props.$snapshot_host !== location.hostname) ||
      (props.$pathname !== undefined && props.$pathname !== location.pathname) ||
      (props.$snapshot_bytes !== undefined && (!Number.isSafeInteger(props.$snapshot_bytes) || Number(props.$snapshot_bytes) < 0)) ||
      (props.$lib !== undefined && props.$lib !== "web") ||
      (props.$lib_version !== undefined && props.$lib_version !== "1.438.7")) return false;
  if (props.distinct_id !== scope.sdk || props.$session_id !== scope.sdkSession ||
      props.$window_id !== scope.sdkWindow || props.token !== ANALYTICS_TOKEN) return false;
  const frames = props.$snapshot_data;
  if (!Array.isArray(frames) || !frames.length) return false;
  const since = Math.max(scope.started, replayStart()), now = Date.now();
  return frames.every(frame => {
    if (!frame || !Number.isSafeInteger(frame.timestamp) || frame.timestamp < since || frame.timestamp > now) return false;
    if (!Number.isInteger(frame.type) || frame.type < 0 || frame.type > 6 || frame.cv ||
        !frame.data || typeof frame.data !== "object" || Array.isArray(frame.data)) return false;
    if (frame.type === 4 && frame.data.href !== replayPage) return false;
    if (frame.type === 2 && (frame.data.node?.type !== 0 || !Array.isArray(frame.data.node.childNodes) ||
        !frame.data.node.childNodes.some((node: {type?:number; tagName?:string}) => node?.type === 2 && node.tagName === "html"))) return false;
    return [frame.data?.payload?.href, frame.data?.href].every(link => link === undefined || link === replayPage);
  });
}
// Require the actual current document before a generation can stream deltas.
// Custom lifecycle and plugin payloads may contain current and prior SDK IDs.
// Remove them entirely, even in an otherwise valid full-frame envelope.
type Frame = { type: number; timestamp: number; data: Record<string, unknown> };
function publicFrames(frames: Frame[], s: CaptureScope) {
  const kept = frames.filter(frame => frame.type <= 4)
    .map(({ type, timestamp, data }) => ({ type, timestamp, data }));
  if (!kept.length) return;
  const first = kept.findIndex(frame => frame.type === 2);
  const meta = kept.findIndex(frame => frame.type === 4);
  if (!s.hasDocument && (first < 0 || meta < 0 || meta >= first ||
      kept[meta].timestamp > kept[first].timestamp || kept.slice(0, first).some(frame => frame.type === 3))) return;
  const encoded = JSON.stringify(kept);
  // SDK, visit, and persistent browser identities never belong inside rrweb.
  if ([s.sdk.replace(/^\$device:/, ""), s.sdkSession, s.sdkWindow, s.view?.id, s.view?.session]
        .some(id => id && encoded.includes(id)) ||
      /"[^"]*(?:session|window|distinct|device|browser)[_-]?id"\s*:|"\$geoip_[^"]*"\s*:/i.test(encoded)) return;
  return kept;
}
function approveSnapshot(event: CaptureEvent): CaptureEvent | null {
  const id = event.uuid;
  if (!scope || typeof id !== "string" || !uuid.test(id) || recent.has(id) || !currentFrame(event.properties)) return null;
  // Allowlist the SDK envelope. Never attach location, person properties or
  // the analytics IDs inside the SDK, its persistence or its event queue.
  const frames = publicFrames(event.properties.$snapshot_data as Frame[], scope);
  const data = frames && readingRoute(location.pathname) ? readingFrames(frames,scope) : frames;
  if (!data) return null;
  const props: Record<string, unknown> = { $snapshot_data: data, $snapshot_bytes: new TextEncoder().encode(JSON.stringify(data)).length };
  for (const key of ["token", "distinct_id", "$session_id", "$window_id", "$lib", "$lib_version", "$snapshot_host"]) {
    if (Object.hasOwn(event.properties, key)) props[key] = event.properties[key];
  }
  Object.assign(props, { $current_url: replayPage, $geoip_disable: true, $ip: "0.0.0.0", $process_person_profile: false });
  const serialized = JSON.stringify(props);
  if (serialized.length > 8_000_000) return null;
  for (const [key, entry] of issued) {
    if (entry.scope !== scope || Date.now() - entry.at > 10000) issued.delete(key);
  }
  if (issued.size >= 4) return null;
  if (recent.size >= 4096) recent.delete(recent.values().next().value!);
  recent.add(id);
  issued.set(id, { scope, serialized, at: Date.now() });
  return { event: "$snapshot", uuid: id, timestamp: event.timestamp, properties: props };
}
// Synchronous final dispatch, after decoding and immediately before original fetch.
function serializeSnapshot(raw: unknown) {
  const frame = raw as CaptureEvent;
  if (frame.event !== "$snapshot" || typeof frame.uuid !== "string") return null;
  const entry = issued.get(frame.uuid);
  issued.delete(frame.uuid);
  const props = frame.properties, now = Date.now();
  if (!entry || scope !== entry.scope || now < entry.at || now - entry.at > 10000 ||
      JSON.stringify(props) !== entry.serialized || !currentFrame(props)) return null;
  const s = entry.scope;
  const data = publicFrames(props.$snapshot_data as Frame[], s);
  if (!data) return null;
  const full = data.some(frame => frame.type === 2);
  const view = s.view;
  if (view) {
    props.distinct_id = "visit-" + view.session;
    props.$session_id = view.session;
    props.$window_id = entry.scope.windowAlias;
  }
  const timestamp = new Date(entry.at).toISOString();
  const body = JSON.stringify({ uuid: frame.uuid, event: "$snapshot", properties: props, timestamp, sent_at: new Date(now).toISOString() });
  if (view && [s.sdk.replace(/^\$device:/, ""), s.sdkSession, s.sdkWindow, view.id].some(id => body.includes(id))) return null;
  const sequence = ++s.sequence;
  return { body, complete(ok: boolean) {
    if (!validScope(s)) return;
    if (!ok) {
      s.hasDocument = false;
      s.sequence++;
    } else if (full && s.sequence === sequence) s.hasDocument = true;
  } };
}
let providerHeatmapsConfig:unknown=false;
export function providerHeatmapsAllowed(config:unknown,path:string):boolean {
  if (!heatmapRouteAllowed(path)) return false;
  if (config===true) return true; // Legacy provider shape, still locally bounded.
  if (!config || typeof config!=="object" || Array.isArray(config)) return false;
  const rule=config as Record<string,unknown>;
  if (Object.keys(rule).sort().join(",")!=="captureMode,urlAllowlist,urlAllowlistEnforced"
    || rule.captureMode!=="url_allowlist" || typeof rule.urlAllowlistEnforced!=="boolean"
    || !Array.isArray(rule.urlAllowlist) || rule.urlAllowlist.length<1 || rule.urlAllowlist.length>3) return false;
  for (const entry of rule.urlAllowlist) {
    if (typeof entry!=="string") return false;
    try {const url=new URL(entry);if(url.origin!=="https://isitusa.com" || url.search || url.hash || entry!==url.origin+url.pathname)return false;}
    catch {return false;}
  }
  // Provider explicitly reports that it does not enforce its list. Intersect it
  // with our independent three-route limit on every config, send and navigation.
  return rule.urlAllowlist.includes("https://isitusa.com"+path);
}
function providerHeatmapsEnabled():boolean {return providerHeatmapsAllowed(providerHeatmapsConfig,location.pathname);}

export function stopReplay() {
  permitted = false;
  invalidate();
  client?.stopSessionRecording();
  if(!heatmapsPermitted)client?.opt_out_capturing({ clear_persistence: true });
}
export function stopHeatmaps() {
  heatmapsPermitted=false;
  abortOptionalRequests("heatmaps");
  client?.set_config({enable_heatmaps:false,capture_heatmaps:false});
  if(!permitted)client?.opt_out_capturing({clear_persistence:true});
}
export function stopOptionalCapture(){
  permitted=false;heatmapsPermitted=false;
  window.clearTimeout(expiryTimer);
  scope = undefined;
  issued.clear();
  abortOptionalRequests();
  client?.stopSessionRecording();
  client?.set_config({enable_heatmaps:false,capture_heatmaps:false});
  client?.opt_out_capturing({clear_persistence:true});
}
function applyCapture(instance:ReplayClient){
  permitted=permitted && replayAllowed();heatmapsPermitted=heatmapsPermitted && heatmapAllowed();
  if(!permitted && !heatmapsPermitted){stopOptionalCapture();return;}
  instance.opt_in_capturing({captureEventName:false});
  // The pinned SDK ignores undefined set_config values. Use an explicit boolean
  // only after its actual remote configuration admits heatmaps.
  const heatmapsActive=heatmapsPermitted && providerHeatmapsEnabled();
  if(!heatmapsActive)abortOptionalRequests("heatmaps");
  instance.set_config({enable_heatmaps:heatmapsActive,capture_heatmaps:heatmapsActive});
  if (!permitted) { invalidate(); instance.stopSessionRecording(); return; }
  // The first new full frame must fall strictly after the last stop. A start
  // queued in the same millisecond cannot outlive that capture generation.
  const generation = replayGeneration();
  const start = () => {
    if (generation !== replayGeneration() || Date.now() < replayStart() ||
        !permitted || !replayAllowed() || replayPage !== location.href) return;
    if (!scope || !validScope(scope)) {
      const choice = analyticsChoice();
      const view = currentRecordingView();
      const revision = recordingRevision();
      // Analytics is enabled but the new pageview has not yet been observed.
      if (!revision || (choice === "yes" && !view)) return;
      instance.get_session_id?.();
      const sdk = instance.get_distinct_id?.();
      if (!sdk || !uuid.test(sdk.replace(/^\$device:/, "")) || !uuid.test(recordingSession) ||
          !uuid.test(recordingWindow) || generation !== replayGeneration()) return;
      const started = Date.now();
      scope = { generation, started, page: replayPage, choice, view, sdk, revision,
        sdkSession: recordingSession, sdkWindow: recordingWindow, hasDocument: false,
        sequence: 0, windowAlias: view ? newSessionId(started) : "" };
      if (view) expireWhenInactive(scope);
    }
    if (scope && validScope(scope)) instance.startSessionRecording();
  };
  if (Date.now() >= replayStart()) start();
  else window.setTimeout(start, 4);
}
let watching = false;
export async function syncReplay() {
  if (!watching && typeof window.addEventListener === "function") {
    watching = true;
    watchReading(stopReplay,()=>scope && validScope(scope) ? scope : undefined);
    window.addEventListener("pagehide", stopOptionalCapture);
    window.addEventListener("pageshow", event => { if (event.persisted) void syncReplay(); });
  }
  watchPublicView(() => {
    // A client navigation may have committed its URL before the streamed
    // profile was present. A fresh validated pageview can now arm it.
    if (readingRoute(location.pathname) && currentRecordingView() && replayAllowed() &&
        (!permitted || replayPage !== location.href)) { void syncReplay(); return; }
    if (!permitted || !replayAllowed() || !client || replayPage !== location.href) return;
    invalidate();
    client.stopSessionRecording();
    applyCapture(client);
  });
  if (publicCaptureRouteAllowed()) prepareRecordingChoice();
  permitted=replayAllowed();heatmapsPermitted=heatmapAllowed();
  const nextPage = permitted ? location.href : "";
  if (replayPage !== nextPage) invalidate();
  replayPage = nextPage;
  if(!permitted && !heatmapsPermitted){stopOptionalCapture();return;}
  installOptionalTransport({token:ANALYTICS_TOKEN,aggregateEvents:EVENTS,aggregate:()=>analyticsChoice()==="yes",snapshot:serializeSnapshot,replay:()=>permitted && replayAllowed(),heatmaps:()=>heatmapsPermitted && providerHeatmapsEnabled() && heatmapAllowed()});
  if(client){applyCapture(client);return;}
  if (!loading) loading = new Promise<void>((resolve, reject) => {
    const configuration = {
      api_host: "https://us.i.posthog.com", defaults: "2026-05-30",
      api_transport: "fetch", request_batching: false, disable_compression: true,
      autocapture: false, capture_pageview: false, capture_pageleave: false,
      capture_exceptions: false, capture_performance: false,
      enable_recording_console_log: false, disable_session_recording: true,
      disable_surveys: true, enable_heatmaps: false, capture_heatmaps: false, person_profiles: "never",
      persistence: "memory", opt_out_capturing_by_default: true,
      ip: false, save_referrer: false, save_campaign_params: false,
      session_recording: {
        // Inspect the actual rrweb document before accepting follow-ups.
        compress_events: false, maskAllInputs: true, maskTextSelector: "*", maskTextFn: maskReplayText, maskAllElementAttributes: true,
        blockSelector: "form, input, textarea, select, iframe, img, video, audio, object, embed, [contenteditable], [data-private], [role=dialog]," + readingBlocks,
        recordCrossOriginIframes: false, recordCanvas: false,
        recordHeaders: false, recordBody: false, recordPerformance: false,
        maskCapturedNetworkRequestFn: (request: { name?: string }) => {
          // This callback also redacts replay's page-location metadata.
          return permitted && replayAllowed() && location.href === replayPage && request.name === replayPage
            ? { name: replayPage } : null;
        },
      },
      before_send: (event: CaptureEvent | null) => {
        if(!event)return null;
        if(event.event==="$$heatmap")return heatmapsPermitted && providerHeatmapsEnabled() && heatmapAllowed()?cleanHeatmap(event,location.pathname,ANALYTICS_TOKEN):null;
        return event.event === "$snapshot" ? approveSnapshot(event) : null;
      },
      loaded: (instance: ReplayClient) => {
        client = instance;
        instance.onSessionId?.((session, windowId) => {
          if (recordingSession && (session !== recordingSession || windowId !== recordingWindow)) {
            invalidate();
            instance.stopSessionRecording();
            const generation = replayGeneration();
            window.setTimeout(() => {
              if (generation === replayGeneration() && permitted && replayAllowed()) applyCapture(instance);
            }, 4);
          }
          recordingSession = session;
          recordingWindow = windowId;
        });
        providerHeatmapsConfig=instance.get_property?.("$heatmaps_enabled_server_side");
        // Public on() API, with the event and property verified in pinned1.438.7.
        instance.on?.("extensionsRemoteConfig", result=>{
          providerHeatmapsConfig=result.ok ? result.config?.heatmaps : false;
          applyCapture(instance);
        });
        applyCapture(instance);
        resolve();
      },
    };
    // Minimal official snippet queue: no capture calls are queued before consent.
    const stub = Object.assign([], { _i: [[ANALYTICS_TOKEN, configuration, "posthog"]], __SV: 1, people: [] });
    (window as ReplayWindow).posthog = stub;
    const script = document.createElement("script");
    script.src = "https://us-assets.i.posthog.com/static/1.438.7/array.js";
    script.integrity = "sha384-yP0TgcBPX7RtVPhewYobtJnM6lTvCAB1nG7x58BO16+ARdSpaLFG39PpngN9a6QB";
    script.crossOrigin = "anonymous"; script.referrerPolicy = "no-referrer"; script.async = true;
    script.onerror = () => { script.remove(); loading = undefined; reject(new Error("Optional replay unavailable")); };
    document.head.appendChild(script);
  });
  await loading.catch(() => { /* Never interfere with browsing if blocked. */ });
}
