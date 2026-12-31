import { isPrivateAnalyticsRoute, optionalAnalyticsExcluded } from "./analytics-privacy";
import { abortAreaRequests, abortOptionalRequests, sendAreaPageview } from "./capture-transport";
import { ISO_COUNTRIES } from "./measurement-region";
import { readingRoute, readingSurface } from "./replay-reading";
import { clearPublicArea, eligiblePublicDefault, measurementPolicyAllowsCapture, pendingPublicArea, preserveLegacyGoogleChoice, publicPageArea, trackGoogleEvent, preferenceKey } from "./google-measurement";

// Explicit aggregate events only. Separately consented replay lives in session-replay.ts.
export const ANALYTICS_CHOICE_KEY = "isitusa.analytics-choice.v1";
export const ANALYTICS_CHOICE_EVENT = "isitusa:analytics-choice";
export const ANALYTICS_SETTINGS_EVENT = "isitusa:analytics-settings";
const ID_KEY = "isitusa.analytics-id.v1", SESSION_KEY = "isitusa.analytics-session.v1";
export const ANALYTICS_TOKEN = "phc_BqJFVdN3fJkmLaaaVkDkLbsBgHrLk2v2cbMGTMCCq8dw"; // Public ingestion token, project 644720.
export const REPLAY_CHOICE_KEY = "isitusa.replay-choice.v1";
const READING_KEY = "isitusa.replay-reading.v1";
export const HEATMAP_CHOICE_KEY = "isitusa.heatmap-choice.v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// RFC 9562 UUIDv7: 48-bit creation time and cryptographically random remainder.
// Keep existing anonymous browser IDs; only incompatible session IDs rotate.
export function newSessionId(now: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let timestamp = now;
  for (let i = 5; i >= 0; i--) { bytes[i] = timestamp % 256; timestamp = Math.floor(timestamp / 256); }
  bytes[6] = (bytes[6] & 15) | 112;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}
export type AnalyticsChoice = "yes" | "no";
export const EVENTS = ["$exception", "$rageclick", "$pageview", "$pageleave", "$web_vitals", "site_active", "page_engagement", "scroll_depth", "county_selected", "map_filter_changed", "zip_search_completed", "species_search_completed", "species_opened", "directory_view_changed", "participation_clicked", "evidence_opened", "source_opened", "county_card_downloaded", "signup_requested", "signup_request_accepted", "signup_request_failed", "sighting_started", "sighting_submitted", "sighting_failed", "contribution_method_selected", "checkout_started", "checkout_opened", "checkout_failed", "crypto_address_copied"] as const;
export type AnalyticsEvent = typeof EVENTS[number];
export type EventProperties = Record<string, string | number | boolean | undefined>;
const ENUMS: Record<string, readonly string[]> = {
  destination: ["join", "report", "volunteer", "support"],
  surface: ["map", "directory", "species", "research", "support", "join", "report"],
  outcome: ["found", "empty", "failed"], view: ["rows", "grid", "compact"],
  frequency: ["once", "monthly"], method: ["card", "crypto"], asset: ["BTC", "ETH", "SOL", "XMR", "XRP", "USDC"],
  format: ["png", "svg"], category: ["plants", "insects", "animals", "fungi", "all", "other"],
  result_bucket: ["0", "1-10", "11-100", "101+"],
};
export function resultBucket(count: number) { return count < 1 ? "0" : count <= 10 ? "1-10" : count <= 100 ? "11-100" : "101+"; }
export function analyticsRoute(pathname: string): string | null {
  if (isPrivateAnalyticsRoute(pathname)) return null;
  if (["/", "/species", "/research", "/about", "/support", "/join", "/report", "/privacy", "/terms", "/brand", "/approach", "/data-sources", "/credits", "/observations"].includes(pathname)) return pathname;
  if (/^\/species\/page\/(?:[2-9]|[1-9]\d+)\/?$/.test(pathname)) return "/species";
  if (/^\/species\/[^/]+\/?$/.test(pathname)) return "/species/[species]";
  return "/not-found";
}
export function safeProperties(properties: EventProperties): EventProperties {
  const result: EventProperties = {};
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value === "string" && ENUMS[key]?.includes(value)) result[key] = value;
    if (["species_id", "source_id"].includes(key) && typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(value)) result[key] = value;
    if (key === "county_id" && typeof value === "string" && /^\d{5}$/.test(value)) result[key] = value;
    if (key === "active_seconds" && typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 60) result[key] = value;
    if (/^\$web_vitals_(LCP|INP|CLS)_value$/.test(key) && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= (key.includes("CLS") ? 10 : 600000)) result[key] = value;
    if (key === "$prev_pageview_duration" && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 86400) result[key] = value;
    if (key === "$prev_pageview_pathname" && typeof value === "string" && analyticsRoute(value)) result[key] = analyticsRoute(value)!;
    if (key === "depth" && typeof value === "number" && [25, 50, 75, 100].includes(value)) result[key] = value;
  }
  return result;
}
// Only stable categories. Neither the original address nor the full browser string leaves this function.
export function trafficFamily(ua: string): string | undefined {
  for (const bot of ["Googlebot", "bingbot", "DuckDuckBot", "GPTBot", "HeadlessChrome", "facebookexternalhit", "Pinterestbot", "Lighthouse"]) {
    if (new RegExp("\\b" + bot + "\\b", "i").test(ua)) return bot;
  }
  if (/bot|crawler|spider|headless|automati|monitor|preview|webdriver|puppeteer|playwright/i.test(ua)) return;
  for (const family of ["EdgiOS", "EdgA", "Edg", "OPR", "SamsungBrowser", "Firefox", "FxiOS", "CriOS", "Chrome", "Safari"]) {
    if (new RegExp("\\b" + family + "/[0-9]").test(ua)) return family;
  }
}

// Pageview only. Emit fixed labels, never the input string or version.
function pageBrowserFields(previous?: string) {
  try {
    const ua = navigator.userAgent;
    if (typeof ua !== "string" || !ua || ua.length > 2048) return { browser_signal: "unknown" };
    const tools = [
      "meta-webindexer", "meta-externalagent/", "Meta-ExternalFetcher", "facebookexternalhit",
      "Google-InspectionTool", "AdsBot-Google", "Googlebot", "GoogleOther", "bingbot", "BingPreview",
      "DuckDuckBot", "Applebot/", "ExaSearchBot/", "Amazonbot", "GPTBot", "OAI-SearchBot", "ChatGPT-User",
      "ClaudeBot", "Claude-User", "Claude-SearchBot", "PerplexityBot", "Bytespider", "YandexBot",
      "Baiduspider", "PetalBot", "AhrefsBot", "SemrushBot", "Pinterestbot", "Twitterbot", "Slackbot",
      "LinkedInBot", "TelegramBot", "Discordbot", "HeadlessChrome", "Lighthouse",
      "UptimeRobot", "Puppeteer", "Playwright", "Selenium", "PhantomJS", "curl", "python-requests/"
    ];
    for (const name of tools) {
      const end = name.endsWith("/") ? "" : "\\b";
      if (new RegExp("\\b" + name + end, "i").test(ua)) return { $raw_user_agent: name };
    }
    // Ambiguous automation and privacy-reduced strings are never promoted to a browser.
    if (navigator.webdriver || /bot|crawler|spider|headless|monitor|preview|webdriver|automati|scanner|prerender/i.test(ua)) {
      return { browser_signal: "unknown" };
    }
    const browser = /\b(?:Edge?|EdgiOS|EdgA)\//.test(ua) ? "Edge"
      : /\b(?:OPR|Opera)\//.test(ua) ? "Opera"
      : /\bSamsungBrowser\//.test(ua) ? "Samsung Internet"
      : /\b(?:Firefox|FxiOS)\//.test(ua) ? "Firefox"
      : /\b(?:Chrome|CriOS)\//.test(ua) ? "Chrome"
      : /\bChromium\//.test(ua) ? "Chromium"
      : /\bSafari\//.test(ua) ? "Safari"
      : /\bAppleWebKit\//.test(ua) ? "WebKit" : "";
    if (browser) return { $browser: browser, $raw_user_agent: previous ?? browser };
  } catch { /* A restricted browser may withhold its agent. */ }
  return { browser_signal: "unknown" };
}

export function entryFields(search: string, referrer: string): EventProperties {
  const missing = { traffic_channel: "Unknown" };
  const q = new URLSearchParams(search);
  const source = q.get("utm_source")?.toLowerCase() || "";
  const medium = q.get("utm_medium")?.toLowerCase() || "";
  const social = ["instagram", "facebook", "pinterest", "reddit", "youtube", "tiktok", "linkedin", "x"];
  const engines = ["google", "bing", "duckduckgo", "yahoo", "brave"];
  if (q.has("utm_source") || q.has("utm_medium") || q.has("utm_campaign") || q.has("gclid") || q.has("msclkid")) {
    if (q.getAll("utm_source").length !== 1 || q.getAll("utm_medium").length !== 1) return missing;
    if (["cpc", "ppc", "paid", "paid_social", "display"].includes(medium)) return { traffic_channel: "Paid tag" };
    if (q.has("gclid") || q.has("msclkid")) return missing;
    if (social.includes(source) && ["social", "organic_social", "organic-social", "organic"].includes(medium))
      return { traffic_channel: "Organic social", traffic_source: source, utm_source: source, utm_medium: "social" };
    if (engines.includes(source) && medium === "organic")
      return { traffic_channel: "Organic search", traffic_source: source, utm_source: source, utm_medium: "organic" };
    if (["newsletter", "isitusa"].includes(source) && medium === "email")
      return { traffic_channel: "Email", traffic_source: source, utm_source: source, utm_medium: "email" };
    return missing;
  }
  if (!referrer) return { traffic_channel: "Direct / no referrer", $referrer: "$direct", $referring_domain: "$direct" };
  try {
    const url = new URL(referrer);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return missing;
    const host = url.hostname.replace(/^www\./, "");
    if (host === "isitusa.com" || host.endsWith(".isitusa.com")) return missing;
    const aliases: Record<string, string> = {
      "google.com": "google", "google.ca": "google", "google.co.uk": "google", "google.com.au": "google",
      "bing.com": "bing", "duckduckgo.com": "duckduckgo", "search.yahoo.com": "yahoo", "search.brave.com": "brave",
      "instagram.com": "instagram", "l.instagram.com": "instagram", "facebook.com": "facebook", "m.facebook.com": "facebook",
      "l.facebook.com": "facebook", "pinterest.com": "pinterest", "reddit.com": "reddit", "tiktok.com": "tiktok",
      "linkedin.com": "linkedin", "x.com": "x", "youtube.com": "youtube", "chatgpt.com": "chatgpt",
      "perplexity.ai": "perplexity", "gemini.google.com": "gemini", "copilot.microsoft.com": "copilot",
    };
    if (!Object.prototype.hasOwnProperty.call(aliases, host)) return { traffic_channel: "Other referral" };
    const label = aliases[host];
    return { traffic_channel: social.includes(label) ? "Organic social" : engines.includes(label) ? "Organic search" : "AI referral",
      traffic_source: label, $referring_domain: host, $referrer: "https://" + host + "/" };
  } catch { return missing; }
}

export function participationDestination(href: string, origin: string) {
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin || url.username || url.password) return;
    return /^\/(join|volunteer|report|support)\/?$/.exec(url.pathname)?.[1];
  } catch { return; }
}

export function privacySignal(): boolean {
  return typeof navigator !== "undefined" && (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true);
}
let withdrawn = false, replayWithdrawn = false, heatmapWithdrawn = false;
// Keep a local count of preference changes in the existing site-only setting.
// No clock, random ID, new key, or transmitted revision. A pending marker
// disables optional capture while the other tab is still updating choices.
function preferenceReady() {
  const saved = localStorage.getItem(preferenceKey);
  if (saved && /^yes:[1-9][0-9]{0,11}$/.test(saved)) {
    // A committed choice cannot silently become a regional grant after a
    // partial storage deletion. Earlier schemas may legitimately omit keys.
    return [ANALYTICS_CHOICE_KEY, HEATMAP_CHOICE_KEY].every(key => {
      const value = localStorage.getItem(key);
      return value === "yes" || value === "no";
    });
  }
  return saved === null || saved === "yes" || saved === "yes:0" || saved === "legacy:0";
}
// A bare legacy grant must be distinguishable from an intervening legacy
// "no" then "yes" even if the storage event has not yet fired. Only seal a
// pre-existing grant before a fresh view or recorder start, never at dispatch.
export function prepareRecordingChoice() {
  if (!replayChoice()) return;
  try {
    const previous = localStorage.getItem(preferenceKey);
    if (previous !== null && previous !== "yes") return;
    if (localStorage.getItem(REPLAY_CHOICE_KEY) !== "yes") return;
    const sealed = previous === "yes" ? "yes:0" : "legacy:0";
    localStorage.setItem(preferenceKey, sealed);
    if (localStorage.getItem(preferenceKey) === sealed && localStorage.getItem(REPLAY_CHOICE_KEY) === "yes") {
      localStorage.setItem(REPLAY_CHOICE_KEY, "yes:0");
    }
  } catch { replayWithdrawn = true; }
}
export function recordingRevision(): string | undefined {
  try {
    const revision = localStorage.getItem(preferenceKey);
    const replay = localStorage.getItem(REPLAY_CHOICE_KEY);
    const site = localStorage.getItem(ANALYTICS_CHOICE_KEY);
    if (site !== null && site !== "yes" && site !== "no") return;
    if (revision === null || revision === "yes") {
      if (replay !== null || !eligiblePublicDefault("replay")) return;
    } else if (!preferenceReady() || replay !== "yes:" + revision.split(":")[1]) return;
    if (revision !== localStorage.getItem(preferenceKey)) return;
    return JSON.stringify([revision, replay, site]);
  } catch { return; }
}
export function analyticsChoice(): AnalyticsChoice | null {
  if (typeof window === "undefined") return null;
  if (withdrawn || privacySignal() || optionalAnalyticsExcluded()) return "no";
  try { if (!preferenceReady()) return "no"; const value = localStorage.getItem(ANALYTICS_CHOICE_KEY); if(!measurementPolicyAllowsCapture())return value==="no"?"no":null; return value === "yes" || value === "no" ? value : eligiblePublicDefault() ? "yes" : null; } catch { return "no"; }
}
export function replayChoice(): boolean {
  if (typeof window === "undefined" || privacySignal() || optionalAnalyticsExcluded() || !measurementPolicyAllowsCapture() || replayWithdrawn) return false;
  try {
    const saved = localStorage.getItem(preferenceKey);
    if ((saved === null || saved === "yes") && localStorage.getItem(REPLAY_CHOICE_KEY) === "yes") return true;
    return !!recordingRevision();
  } catch { return false; }
}
export function heatmapChoice(): boolean {
  if (typeof window === "undefined" || privacySignal() || optionalAnalyticsExcluded() || !measurementPolicyAllowsCapture() || heatmapWithdrawn) return false;
  try {
    if (!preferenceReady()) return false;
    const value=localStorage.getItem(HEATMAP_CHOICE_KEY);
    if(value==="yes"||value==="no")return value==="yes";
    // Earlier Turn all off choices must not become a new heatmap grant.
    if([ANALYTICS_CHOICE_KEY,REPLAY_CHOICE_KEY,"isitusa.google-analytics-choice.v1"].some(key=>localStorage.getItem(key)==="no"))return false;
    return eligiblePublicDefault("heatmaps");
  } catch { return false; }
}
const AREA_CHOICE_KEY = "isitusa.posthog-geoip-choice.v1";
// This additional choice is never inferred from regional defaults or an
// older site grant. Bind it to the same completed settings revision.
function areaGrant(): string | undefined {
  try {
    if (analyticsChoice() !== "yes" || !measurementPolicyAllowsCapture() ||
        localStorage.getItem(ANALYTICS_CHOICE_KEY) !== "yes") return;
    const revision = localStorage.getItem(preferenceKey);
    if (revision && /^yes:[1-9][0-9]{0,11}$/.test(revision) &&
        localStorage.getItem(AREA_CHOICE_KEY) === revision &&
        localStorage.getItem(preferenceKey) === revision) return revision;
  } catch { /* No usable preference. */ }
}
export function geoipChoice(): boolean { return !!areaGrant(); }
function readingChoice(): boolean {
  const revision = localStorage.getItem(preferenceKey);
  const choice = localStorage.getItem(REPLAY_CHOICE_KEY);
  const marker = localStorage.getItem(READING_KEY);
  if (choice === null && marker === null && (revision === null || revision === "yes"))
    return eligiblePublicDefault("replay");
  return !!revision && /^yes:[1-9][0-9]{0,11}$/.test(revision) && marker === revision && choice === revision
    && localStorage.getItem(preferenceKey) === revision;
}
export function setAnalyticsChoice(value: AnalyticsChoice, replay = false, heatmaps = false, geoip?: boolean, readingEnabled = false) {
  const area = value === "yes" && (geoip === undefined ? geoipChoice() :
    geoip === true && analyticsChoice() === "yes" && measurementPolicyAllowsCapture());
  cancelArea();
  abortOptionalRequests();
  recordableView = undefined;
  withdrawn = value === "no";
  if (withdrawn) forgetPublicView();
  heatmapWithdrawn = !heatmaps;
  try {
    const old = localStorage.getItem(preferenceKey);
    const reading = replay && (readingEnabled === true || readingChoice());
    const revision = Number(old?.split(":")[1] || "0") + 1;
    if (!Number.isSafeInteger(revision) || revision < 1 || revision > 999999999999) throw Error("Invalid preference revision");
    preserveLegacyGoogleChoice();
    const pending = "pending:" + revision;
    localStorage.setItem(preferenceKey, pending);
    if (localStorage.getItem(preferenceKey) !== pending) throw Error("Preference write interrupted");
    localStorage.setItem(ANALYTICS_CHOICE_KEY, value);
    localStorage.setItem(REPLAY_CHOICE_KEY, replay ? "yes:" + revision : "no");
    if (reading) localStorage.setItem(READING_KEY, "yes:" + revision);
    else localStorage.removeItem(READING_KEY);
    localStorage.setItem(HEATMAP_CHOICE_KEY, heatmaps ? "yes" : "no");
    if (area) localStorage.setItem(AREA_CHOICE_KEY, "yes:" + revision);
    else localStorage.removeItem(AREA_CHOICE_KEY);
    if (value === "no") { localStorage.removeItem(ID_KEY); localStorage.removeItem(SESSION_KEY); }
    if (localStorage.getItem(preferenceKey) !== pending ||
        localStorage.getItem(READING_KEY) !== (reading ? "yes:" + revision : null) ||
        localStorage.getItem(AREA_CHOICE_KEY) !== (area ? "yes:" + revision : null) ||
        localStorage.getItem(ANALYTICS_CHOICE_KEY) !== value ||
        localStorage.getItem(REPLAY_CHOICE_KEY) !== (replay ? "yes:" + revision : "no") ||
        localStorage.getItem(HEATMAP_CHOICE_KEY) !== (heatmaps ? "yes" : "no")) throw Error("Preference write interrupted");
    localStorage.setItem(preferenceKey, "yes:" + revision);
    if (localStorage.getItem(preferenceKey) !== "yes:" + revision) throw Error("Preference commit interrupted");
    replayWithdrawn = !replay;
  } catch {
    withdrawn = replayWithdrawn = heatmapWithdrawn = true;
    forgetPublicView();
    for (const key of [ANALYTICS_CHOICE_KEY, REPLAY_CHOICE_KEY, HEATMAP_CHOICE_KEY]) {
      try { localStorage.setItem(key, "no"); } catch { /* Storage unavailable. */ }
    }
    for (const key of [ID_KEY, SESSION_KEY, AREA_CHOICE_KEY, READING_KEY]) {
      try { localStorage.removeItem(key); } catch { /* Storage unavailable. */ }
    }
  }
  window.dispatchEvent(new Event(ANALYTICS_CHOICE_EVENT));
}
// Per-document bookkeeping only. Neither value is persisted.
let consumedLanding = false;
let currentView: { path: string; id: string; session: string; started: number } | undefined;
let expiresAt = 0;
// A measured view is eligible for a joint recording only if both choices
// covered that view. Granting permission later cannot upgrade it.
let recordableView: typeof currentView;
let viewRevision: string | undefined;
let viewChanged: (() => void) | undefined;
// Route membership alone never authorizes recording.
export function replayRouteAllowed(path: string): boolean {
  return ["/about", "/brand", "/approach", "/data-sources", "/credits"].includes(path) || readingRoute(path);
}
export function publicCaptureRouteAllowed(): boolean {
  if (typeof window === "undefined" || !["https://isitusa.com", "https://www.isitusa.com"].includes(location.origin)
    || location.href !== location.origin + location.pathname || location.search || location.hash
    || !replayRouteAllowed(location.pathname)) return false;
  if (readingRoute(location.pathname)) {
    try {
      return readingChoice() && readingSurface(location.pathname) && (!location.pathname.startsWith("/species/page/") || !!renderedDirectory(location.pathname));
    } catch { return false; }
  }
  return !document.querySelector("main form, main textarea, main select, main [contenteditable], main iframe, main [data-private]")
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
export function watchPublicView(fn: () => void) {
  if (!viewChanged && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", releaseView);
    window.addEventListener("storage", e => {
      if (e.key === SESSION_KEY && currentPublicView()) {
        // A routine heartbeat from another tab need not release this view.
        try { if (JSON.parse(e.newValue || "null")?.id === currentView?.session) return; } catch { /* invalidate */ }
      }
      if (!e.key || [SESSION_KEY, ID_KEY, ANALYTICS_CHOICE_KEY, REPLAY_CHOICE_KEY, READING_KEY, preferenceKey, "isitusa.analytics-exclude.v1"].includes(e.key)) {
        recordableView = undefined;
        abortOptionalRequests("replay");
      }
    });
  }
  viewChanged = fn;
}
export function currentRecordingView() {
  return recordableView && currentPublicView() === recordableView && replayChoice() && viewRevision &&
      viewRevision === recordingRevision() ? recordableView : undefined;
}
export function recordingDeadline() { return expiresAt; }
function releaseView() {
  currentView = recordableView = undefined;
  abortOptionalRequests("replay");
}
export function forgetPublicView() {
  releaseView();
  clearPublicArea();
}
// Only report diagnostic events for an observed, unexpired public view.
export function currentPublicView() {
  if (!currentView || location.origin !== "https://isitusa.com" || currentView.path !== location.pathname ||
      analyticsChoice() !== "yes" || !analyticsRoute(location.pathname)) return;
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    const now = Date.now();
    if (session?.id === currentView.session && session.started === currentView.started &&
        localStorage.getItem(ID_KEY) === currentView.id &&
        Number.isFinite(session.started) && Number.isFinite(session.last) &&
        session.started <= session.last && session.last <= now &&
        now - session.last <= 1800000 && now - session.started < 86400000) {
      expiresAt = Math.min(session.last + 1800001, session.started + 86400000);
      return currentView;
    }
  } catch { /* No storage means no diagnostic. */ }
}
let renderedMissingPath: string | undefined;
function landingForThisDocument(): EventProperties {
  const missing = { traffic_channel: "Unknown" };
  if (consumedLanding) return missing;
  try {
    const navigation = window.performance?.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation && (navigation.type !== "navigate" || new URL(navigation.name).pathname !== window.location.pathname)) return missing;
    return entryFields(window.location.search, document.referrer);
  } catch { return missing; }
}
let minuteStart = 0, minuteCount = 0;
let areaWatching = false;
let areaGeneration = 0, activeGrant: string | undefined;
function cancelArea() { areaGeneration++; abortAreaRequests(); }
function renderedProfile(path: string, properties: EventProperties): string | undefined {
  const id = safeProperties(properties).species_id;
  if (typeof id !== "string" || !/^\/species\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) return;
  const main = document.querySelector<HTMLElement>("main#main-content");
  if (main?.dataset?.profilePath === path && main.dataset.speciesId === id) return id;
}
function renderedDirectory(path: string) {
  const current = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const label = document.querySelector("main#main-content.species-page nav.directory-pagination span")?.textContent;
  const pages = label?.trim().match(/^Page ([1-9]\d*) of ([1-9]\d*)$/);
  return current?.href === location.origin + path && pages && path === "/species/page/" + pages[1] &&
    Number.isSafeInteger(Number(pages[2])) && Number(pages[1]) >= 2 && Number(pages[1]) <= Number(pages[2]);
}
function areaPage(path: string, family: string | undefined): boolean {
  if (!family || !["EdgiOS","EdgA","Edg","OPR","SamsungBrowser","Firefox","FxiOS","CriOS","Chrome","Safari"].includes(family) ||
      location.origin !== "https://isitusa.com" || location.href !== location.origin + path ||
      !document.querySelector("main") ||
      document.querySelector("main.not-found-page, main [data-private], main iframe, main [contenteditable]")) return false;
  // The public atlas embeds its search controls even on first render. Only
  // the idle, empty controls are permitted. Never inspect any input value.
  if (document.querySelector(path === "/"
    ? 'main form:not(.atlas-search[role="search"]), main form.atlas-search :focus, main form.atlas-search input:not(:placeholder-shown)'
    : "main form")) return false;
  if (!["/", "/species", "/research", "/about", "/brand", "/approach", "/data-sources", "/credits", "/observations", "/terms"].includes(path) &&
      !/^\/species\/(?:page\/(?:[2-9]|[1-9]\d+)|[a-z0-9]+(?:-[a-z0-9]+)*)$/.test(path)) return false;
  if (path.startsWith("/species/page/") && !renderedDirectory(path)) return false;
  // Only the existing trusted, same-origin regional response can establish
  // a fresh known area. No estimate is copied into an enriched request.
  return ISO_COUNTRIES.has(publicPageArea().$geoip_country_code);
}
function watchAreaWithdrawal() {
  if (areaWatching) return;
  areaWatching = true;
  window.addEventListener("storage", e => {
    if (!e.key || [AREA_CHOICE_KEY, ANALYTICS_CHOICE_KEY, preferenceKey, ID_KEY, "isitusa.analytics-exclude.v1"].includes(e.key) ||
        (e.key === SESSION_KEY && !currentPublicView())) cancelArea();
  });
  // The controller also emits this event after routine policy synchronization.
  // Do not discard an authorized view just because its route re-rendered.
  window.addEventListener(ANALYTICS_CHOICE_EVENT, () => {
    if (analyticsChoice() !== "yes" || activeGrant !== areaGrant()) cancelArea();
  });
  for (const name of ["pagehide", "popstate", "hashchange"]) {
    window.addEventListener(name, cancelArea);
  }
}
export function track(event: AnalyticsEvent, properties: EventProperties = {}, page?: string, receipt?: string): void {
  if (typeof window === "undefined" || !EVENTS.includes(event)) return;
  if (areaWatching && (event === "$pageview" || event === "$pageleave")) cancelArea();
  const refresh = event === "$pageview" && pendingPublicArea();
  if (refresh && analyticsChoice() === "yes" && analyticsRoute(location.pathname)) {
    const url = location.href, revision = areaGrant(), generation = areaGeneration;
    const observed = safeProperties(properties);
    activeGrant = revision;
    watchAreaWithdrawal();
    void refresh.then(() => {
      if (generation === areaGeneration && location.href === url && revision === areaGrant() &&
          analyticsChoice() === "yes") track(event, observed, page, receipt);
    }).catch(() => {});
    return;
  }
  const diagnostic = event === "$exception" || event === "$rageclick";
  if (!diagnostic && event !== "participation_clicked") trackGoogleEvent(event, properties, receipt);
  if (analyticsChoice() !== "yes") return;
  const requested = page ?? window.location.pathname;
  let route = analyticsRoute(requested);
  if (!analyticsRoute(window.location.pathname)) return;
  if (!route || !["isitusa.com", "www.isitusa.com"].includes(window.location.hostname)) return;
  // Keep the previous view's classification through route cleanup, including
  // a leave that runs after the next document tree has already rendered.
  const isCurrent = requested === window.location.pathname;
  const missing = isCurrent && typeof document !== "undefined" && !!document.querySelector?.("main#main-content.not-found-page");
  if (event === "$pageview" && isCurrent) renderedMissingPath = missing ? requested : undefined;
  if (missing || renderedMissingPath === requested) route = "/not-found";
  if (route === "/not-found" && event === "participation_clicked") return;
  const eligible = isCurrent && route !== "/not-found" && window.location.origin === "https://isitusa.com";
  const grant = event === "$pageview" && eligible ? areaGrant() : undefined;
  if (diagnostic && (!eligible || !currentPublicView())) return;
  const now = Date.now();
  if (now - minuteStart >= 60000) { minuteStart = now; minuteCount = 0; }
  if (minuteCount >= 30) return;
  try {
    let id = localStorage.getItem(ID_KEY);
    if (!id || !UUID.test(id)) { id = crypto.randomUUID(); localStorage.setItem(ID_KEY, id); }
    let session: { id: string; last: number; count: number; started: number; hasEntry?: boolean } | null = null;
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { /* Replace malformed state. */ }
    if (!session || !SESSION_UUID.test(session.id) || !Number.isFinite(session.last) || !Number.isFinite(session.started) || !Number.isFinite(session.count) || now < session.last || now - session.last > 1800000 || now - session.started >= 86400000) session = { id: newSessionId(now), last: now, started: now, count: 0 };
    if (session.count >= 500) return;
    if (diagnostic && (currentView?.session !== session.id || currentView.id !== id)) return;
    const firstView = event === "$pageview" && session.hasEntry !== true;
    const entry = firstView ? landingForThisDocument() : {};
    if (event === "$pageview") consumedLanding = true;
    if (firstView) session.hasEntry = true;
    const family = trafficFamily(navigator.userAgent || "");
    session.last = now; session.count++; minuteCount++;
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    const candidate = event === "$pageview" && eligible && publicCaptureRouteAllowed();
    if (candidate) prepareRecordingChoice();
    const linkable = candidate && replayChoice() ? recordingRevision() : undefined;
    const profile = event === "$pageview" && route === "/species/[species]";
    const identity = profile ? renderedProfile(requested, properties) : undefined;
    const enriched = grant && areaGrant() === grant && areaPage(requested, family) && (!profile || !!identity);
    const body = JSON.stringify({ api_key: ANALYTICS_TOKEN, distinct_id: id, event, timestamp: new Date(now).toISOString(), properties: {
      ...(enriched ? { traffic_channel: entry.traffic_channel, traffic_source: entry.traffic_source } : entry),
      ...(event === "$pageview" && eligible ? pageBrowserFields(family) : { $raw_user_agent: family }),
      ...(profile ? (identity ? { species_id: identity } : {}) : diagnostic || enriched ? {} : safeProperties(properties)),
      ...(event === "$pageview" && eligible ? { ...(grant ? {} : publicPageArea()), isitusa_signals_version: 1 } : {}),
      ...(linkable ? { isitusa_replay_link_version: 1 } : {}),
      ...(event === "$rageclick" ? { isitusa_signals_version: 1, interaction: "repeated_public_control" } : {}),
      ...(event === "$exception" ? {
        isitusa_signals_version: 1, $lib: "web",
        $exception_list: [{
          type: typeof properties.kind === "string" && ["TypeError", "ReferenceError", "RangeError", "SyntaxError"].includes(properties.kind) ? properties.kind : "Error",
          value: "Uncaught error in the public site bundle",
          mechanism: { type: "onerror", handled: false, synthetic: false },
        }],
      } : {}),
      ...(event === "$pageleave" ? { $prev_pageview_pathname: route } : {}),
      $current_url: "https://isitusa.com" + route, $pathname: route,
      $host: "isitusa.com", $session_id: session.id, $process_person_profile: false, $is_identified: false,
      ...(enriched ? { isitusa_area_request_version: 1 } : { $geoip_disable: true, $ip: "0.0.0.0", ip: "0.0.0.0" }),
      schema_version: 1, environment: "production",
      viewport: window.innerWidth < 640 ? "phone" : window.innerWidth < 1024 ? "tablet" : "desktop",
    } });
    if (currentView && (currentView.id !== id || currentView.session !== session.id ||
        (event === "$pageleave" && requested === currentView.path))) releaseView();
    if (enriched) {
      activeGrant = grant;
      watchAreaWithdrawal();
      const frozenSession = session.id;
      sendAreaPageview(body, () => grant === areaGrant() && areaPage(requested, family) &&
        (!profile || renderedProfile(requested, properties) === identity) &&
        localStorage.getItem(ID_KEY) === id && JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.id === frozenSession);
    } else {
      void fetch("https://us.i.posthog.com/i/v0/e/", { method: "POST", body, headers: { "Content-Type": "text/plain" }, credentials: "omit", referrerPolicy: "no-referrer", keepalive: true }).catch(() => {});
    }
    if (event === "$pageview") {
      if (currentView) releaseView();
      currentView = eligible ? { path: requested, id, session: session.id, started: session.started } : undefined;
      recordableView = linkable ? currentView : undefined;
      viewRevision = linkable;
      viewChanged?.();
    }
  } catch { /* Analytics must never block a visitor's task. */ }
}
