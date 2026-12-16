import { abortOptionalRequests, installOptionalTransport, replayGeneration, replayStart } from "./capture-transport";
import { cleanHeatmap, type CaptureEvent } from "./heatmap-privacy";
import { maskReplayText } from "./replay-public-text";
import { ANALYTICS_TOKEN, EVENTS, analyticsChoice, analyticsRoute, replayChoice, heatmapChoice } from "./telemetry";

// Only public information pages. No atlas location searches, checkout, intake,
// subscriptions, authentication or team pages enter a recording.
export function replayRouteAllowed(path: string): boolean {
  return ["/about", "/brand", "/approach", "/data-sources", "/credits"].includes(path);
}
function publicCaptureRouteAllowed(): boolean {
  return typeof window !== "undefined"
    && ["isitusa.com", "www.isitusa.com"].includes(location.hostname)
    && !location.search && !location.hash && replayRouteAllowed(location.pathname)
    && !document.querySelector("main form, main textarea, main select, main [contenteditable], main iframe, main [data-private]")
    && publicInputsAllowed();
}
function publicInputsAllowed():boolean {
  if (!document.querySelector("main input")) return true;
  if (location.pathname!=="/brand" || typeof document.querySelectorAll!=="function") return false;
  const inputs=Array.from(document.querySelectorAll<HTMLInputElement>("main input"));
  const names=new Set(["symbol-color","symbol-name-color","wordmark-color","full-name-color"]);
  const colors=new Set(["green","black","white"]);
  return inputs.length>0 && inputs.length<=12 && inputs.every(input=>input.type==="radio" && names.has(input.name) && colors.has(input.value));
}
export function replayAllowed():boolean {return publicCaptureRouteAllowed() && replayChoice();}
export function heatmapRouteAllowed(path:string):boolean {return ["/about","/brand","/approach"].includes(path);}
export function heatmapAllowed():boolean {return publicCaptureRouteAllowed() && heatmapRouteAllowed(location.pathname) && heatmapChoice();}

type ReplayClient = {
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
// Keep the SDK's separate, memory-only IDs. No aggregate identity, geography,
// or browser data is copied into a recording. Check again after body decoding.
function currentFrame(props: Record<string, unknown>): boolean {
  if (!permitted || !replayAllowed() || !replayPage || location.href !== replayPage) return false;
  if (props.$current_url !== undefined && props.$current_url !== replayPage) return false;
  if (recordingSession && props.$session_id !== recordingSession) return false;
  if (recordingWindow && props.$window_id !== recordingWindow) return false;
  const frames = props.$snapshot_data;
  if (!Array.isArray(frames)) return false;
  if (!frames.length) return props.$current_url === replayPage;
  const since = replayStart(), now = Date.now();
  return frames.every(frame => {
    if (!frame || !Number.isFinite(frame.timestamp) || frame.timestamp < since || frame.timestamp > now) return false;
    if (frame.type === 4 && frame.data?.href !== replayPage) return false;
    const link = frame.data?.payload?.href ?? frame.data?.href;
    return link === undefined || link === replayPage;
  });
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
  abortOptionalRequests("replay");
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
  if (!permitted) { instance.stopSessionRecording(); return; }
  // The first new full frame must fall strictly after the last stop. A start
  // queued in the same millisecond cannot outlive that capture generation.
  const generation = replayGeneration();
  const start = () => {
    if (generation === replayGeneration() && Date.now() >= replayStart() &&
        permitted && replayAllowed() && replayPage === location.href) instance.startSessionRecording();
  };
  if (Date.now() >= replayStart()) start();
  else window.setTimeout(start, 4);
}
export async function syncReplay() {
  permitted=replayAllowed();heatmapsPermitted=heatmapAllowed();
  const nextPage = permitted ? location.href : "";
  if (replayPage !== nextPage) abortOptionalRequests("replay");
  replayPage = nextPage;
  if(!permitted && !heatmapsPermitted){stopOptionalCapture();return;}
  installOptionalTransport({token:ANALYTICS_TOKEN,aggregateEvents:EVENTS,aggregate:()=>analyticsChoice()==="yes",frame:currentFrame,replay:()=>permitted && replayAllowed(),heatmaps:()=>heatmapsPermitted && providerHeatmapsEnabled() && heatmapAllowed()});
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
        maskAllInputs: true, maskTextSelector: "*", maskTextFn: maskReplayText, maskAllElementAttributes: true,
        blockSelector: "form, input, textarea, select, iframe, img, video, audio, object, embed, [contenteditable], [data-private], [role=dialog]",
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
        if(event.event!=="$snapshot" || !currentFrame(event.properties))return null;
        for (const key of Object.keys(event.properties)) {
          if (/url|pathname|referr|initial|utm_/i.test(key)) delete event.properties[key];
        }
        event.properties.$current_url = "https://isitusa.com" + analyticsRoute(location.pathname);
        event.properties.$geoip_disable = true;
        event.properties.$ip = "0.0.0.0";
        event.properties.$process_person_profile = false;
        return event;
      },
      loaded: (instance: ReplayClient) => {
        client = instance;
        instance.onSessionId?.((session, windowId) => {
          if (recordingSession && (session !== recordingSession || windowId !== recordingWindow)) abortOptionalRequests();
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
