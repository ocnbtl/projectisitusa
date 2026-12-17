import { isPrivateAnalyticsRoute, optionalAnalyticsExcluded } from "./analytics-privacy";
const origin = "https://isitusa.com";
const measurementId = process.env.NEXT_PUBLIC_ISITUSA_GA4_ID || "";
const choiceKey = "isitusa.google-analytics-choice.v1";
const analyticsChoiceKey = "isitusa.analytics-choice.v1";
const siteOnlyKey = "isitusa.analytics-choice.site-only.v1";
export const preferenceKey = siteOnlyKey;
const cookiePrefix = "isitusa_ga4";
const framePath = "/measurement/ga4.html";
const pages = new Map([
  ["/", "Map"], ["/species", "Species directory"], ["/research", "Research"],
  ["/about", "About"], ["/support", "Support"], ["/join", "Email updates"],
  ["/report", "Report a sighting"], ["/volunteer", "Volunteer"],
  ["/approach", "Our approach"], ["/data-sources", "Data sources"],
  ["/credits", "Credits"], ["/observations", "Reviewed sightings"],
  ["/brand", "Brand kit"], ["/privacy", "Privacy"], ["/terms", "Terms"],
]);

const referrerHosts = new Set([
  "google.com", "google.ca", "google.co.uk", "google.com.au",
  "bing.com", "duckduckgo.com", "search.yahoo.com", "search.brave.com",
  "chatgpt.com", "perplexity.ai", "gemini.google.com", "copilot.microsoft.com",
  "facebook.com", "instagram.com", "tiktok.com", "x.com", "reddit.com",
]);

type MeasurementEvent = {
  name: string;
  page: string;
  title: string;
  fields: Record<string, string>;
};

let frame: HTMLIFrameElement | null = null;
let ready = false;
let pending: MeasurementEvent[] = [];
let lastPath: string | null = null;
let previousPage = "";
let explicitlyWithdrawn = false;
let defaultAllowed = false, replayDefaultAllowed = false, heatmapDefaultAllowed = false, policyKnown = false, policyBlocked = false;
let eligibilityCheck: Promise<void> | undefined;
let settingsCheck = false;
let publicRefresh: Promise<void> | undefined;
export function pendingPublicArea() { return publicRefresh; }
const outcomeReceipts = new Set<string>();

export const googleMeasurementConfigured = /^G-[A-Z0-9]{6,16}$/.test(measurementId);

export function googlePage(pathname: string) {
  if (isPrivateAnalyticsRoute(pathname)) return null;
  const path = pathname === "/" ? pathname : pathname.replace(/\/$/, "");
  const title = pages.get(path);
  if (title) return { page: path, title };
  if (/^\/species\/page\/[2-9]\d*$|^\/species\/page\/1\d+$/.test(path)) {
    return { page: "/species", title: "Species directory" };
  }
  if (/^\/species\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) {
    return { page: "/species/profile", title: "Species profile" };
  }
  return null;
}

export function safeGoogleReferrer(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, "");
    return url.protocol === "https:" && referrerHosts.has(host) ? "https://" + host + "/" : "";
  } catch {
    return "";
  }
}

export function googleAnalyticsChoice() {
  if (typeof window === "undefined" || explicitlyWithdrawn || !googleMeasurementConfigured || !measurementPolicyAllowsCapture()) return false;
  if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return false;
  try {
    const saved = localStorage.getItem(choiceKey);
    if (saved === "yes" || saved === "no") return saved === "yes";
    return eligiblePublicDefault();
  } catch {
    return false;
  }
}

// Memory only. This object is never passed to the Google frame.
let area: Record<string, string> = {}, areaExpires = 0;
export function clearPublicArea() { area = {}; areaExpires = 0; }
export function publicPageArea() {
  return Date.now() < areaExpires && measurementPolicyAllowsCapture() ? { ...area } : {};
}

// One host-verified eligibility result; saved vendor declines remain independent.
export function eligiblePublicDefault(feature:"aggregate"|"replay"|"heatmaps"="aggregate"): boolean {
  if (!measurementPolicyAllowsCapture()) return false;
  try { return (feature==="replay"?replayDefaultAllowed:feature==="heatmaps"?heatmapDefaultAllowed:defaultAllowed) && !legacyAllOff(); } catch { return false; }
}

export function measurementPolicyAllowsCapture():boolean {
  return typeof window!=="undefined" && policyKnown && !policyBlocked && !optionalAnalyticsExcluded() && navigator.doNotTrack!=="1" && !(navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl;
}
export function measurementPolicyHardBlocked():boolean {return policyKnown && policyBlocked;}

function legacyAllOff() {
  return !/^yes(?::[0-9]+)?$/.test(localStorage.getItem(siteOnlyKey) || "") && localStorage.getItem(analyticsChoiceKey) === "no";
}

export function preserveLegacyGoogleChoice() {
  // The previous interface used this setting as a master opt-out. Preserve
  // that decision before reusing the existing setting for PostHog alone.
  if (legacyAllOff() && localStorage.getItem(choiceKey) === null) localStorage.setItem(choiceKey, "no");
}

export function resolveGoogleAnalyticsDefault({ settingsOnly = false }: { settingsOnly?: boolean } = {}): Promise<void> | undefined {
  if (typeof window === "undefined" ||
      location.origin !== origin || (!googlePage(location.pathname) && !(settingsOnly && location.pathname === "/privacy")) || optionalAnalyticsExcluded() ||
      navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  try {
    localStorage.getItem(choiceKey);
  } catch {
    return;
  }
  // Settings never requests an estimate. Refresh exactly once when the first
  // public document becomes eligible. Serialize the two policy reads so an
  // older settlement cannot replace current eligibility.
  if (!settingsOnly && settingsCheck && eligibilityCheck) {
    settingsCheck = false;
    const refresh = eligibilityCheck.then(() => {
      if (!measurementPolicyAllowsCapture() || isPrivateAnalyticsRoute(location.pathname)) return;
      eligibilityCheck = undefined;
      return resolveGoogleAnalyticsDefault();
    }).finally(() => { publicRefresh = undefined; });
    publicRefresh = eligibilityCheck = refresh;
    return refresh;
  }
  if (!eligibilityCheck) {
    settingsCheck = settingsOnly;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2500);
    const headers: Record<string, string> = {};
    try {
      const choice = localStorage.getItem(analyticsChoiceKey);
      if (!settingsOnly && !isPrivateAnalyticsRoute(location.pathname) && choice !== "no") {
        headers["X-Isitusa-Public-Area"] = choice === "yes" ? "enabled" : "default";
      }
    } catch { /* No area request when storage is unavailable. */ }
    eligibilityCheck = fetch("/measurement/default", {
      headers, referrerPolicy: "no-referrer",
      cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
    })
      .then(response => {
        const policy=response.headers.get("X-Isitusa-Measurement-Policy");
        policyKnown=(response.status===204 && policy==="eligible") || (response.status===403 && policy==="consent-required") || (response.status===451 && policy==="blocked");
        policyBlocked=response.status===451 && policy==="blocked";
        const bits=response.headers.get("X-Isitusa-Measurement-Defaults");
        const validBits=typeof bits==="string" && /^[01]{3}$/.test(bits);
        // A partial/older/malformed response cannot silently grant all features.
        defaultAllowed=policyKnown && response.status===204 && validBits && bits[0]==="1";
        heatmapDefaultAllowed=policyKnown && response.status===204 && validBits && bits[1]==="1";
        replayDefaultAllowed=policyKnown && response.status===204 && validBits && bits[2]==="1";
        const requested = headers["X-Isitusa-Public-Area"];
        if (!requested || !validBits || !measurementPolicyAllowsCapture() || isPrivateAnalyticsRoute(location.pathname)) return;
        const choice = localStorage.getItem(analyticsChoiceKey);
        if (choice === "no" || (!defaultAllowed && !(requested === "enabled" && choice === "yes"))) return;
        const country = response.headers.get("X-Isitusa-Country") || "";
        if (!/^[A-Z]{2}$/.test(country)) return;
        area = { $geoip_country_code: country };
        areaExpires = Date.now() + 1800000;
        const region = response.headers.get("X-Isitusa-Region") || "";
        if (/^[A-Z0-9]{1,3}$/.test(region)) area.$geoip_subdivision_1_code = region;
        const city = decodeURIComponent(response.headers.get("X-Isitusa-City") || "");
        if (/^\p{L}[\p{L}\p{M} .’'-]{0,63}$/u.test(city)) area.$geoip_city_name = city;
      })
      .catch(() => { /* Fail closed if eligibility cannot be confirmed. */ })
      .finally(() => window.clearTimeout(timeout));
  }
  return eligibilityCheck;
}

function mayMeasure() {
  return typeof window !== "undefined" && location.origin === origin &&
    !optionalAnalyticsExcluded() && googleAnalyticsChoice() && googlePage(location.pathname) !== null;
}

export function stopGoogleMeasurement() {
  // Set the vendor opt-out before destroying the document so its unload
  // listeners cannot emit a final engagement event after withdrawal.
  if (frame?.contentWindow) {
    (frame.contentWindow as Window & Record<string, unknown>)["ga-disable-" + measurementId] = true;
  }
  frame?.remove();
  frame = null;
  ready = false;
  pending = [];
  lastPath = null;
  previousPage = "";
}

function clearGoogleCookies() {
  try {
    for (const cookie of document.cookie.split(";")) {
      const name = cookie.trim().split("=")[0];
      if (name.startsWith(cookiePrefix + "_") && /^[\w-]+$/.test(name)) {
        document.cookie = name + "=; Max-Age=0; Path=/; Secure; SameSite=Lax";
      }
    }
  } catch { /* A browser may block cookie access. The frame is already stopped. */ }
}

export function setGoogleAnalyticsChoice(enabled: boolean) {
  explicitlyWithdrawn = !enabled;
  if (!enabled) {
    stopGoogleMeasurement();
    clearGoogleCookies();
  }
  try {
    localStorage.setItem(choiceKey, enabled ? "yes" : "no");
  } catch { /* No stored consent means no collection. */ }
}

function post(event: MeasurementEvent) {
  frame?.contentWindow?.postMessage({ type: "isitusa-ga4-event", event }, origin);
}

function send(event: MeasurementEvent) {
  if (!mayMeasure()) return;
  if (!frame) {
    const element = document.createElement("iframe");
    element.hidden = true;
    element.title = "Optional site measurement";
    element.setAttribute("aria-hidden", "true");
    element.setAttribute("sandbox", "allow-scripts allow-same-origin");
    element.referrerPolicy = "no-referrer";
    element.src = framePath;
    element.addEventListener("load", () => {
      if (frame !== element || !mayMeasure()) return;
      element.contentWindow?.postMessage({ type: "isitusa-ga4-start", measurementId, defaultAllowed }, origin);
      ready = true;
      for (const item of pending) post(item);
      pending = [];
    }, { once: true });
    frame = element;
    document.body.append(element);
  }
  if (ready) post(event);
  else if (pending.length < 30) pending.push(event);
}

export function syncGooglePage(pathname: string) {
  if (!googleMeasurementConfigured || location.origin !== origin) return;
  const page = googlePage(pathname);
  if (!mayMeasure() || !page) {
    stopGoogleMeasurement();
    if (!googleAnalyticsChoice()) clearGoogleCookies();
    return;
  }
  if (lastPath === pathname) return;
  const referrer = previousPage || (lastPath === null ? safeGoogleReferrer(document.referrer) : "");
  lastPath = pathname;
  previousPage = origin + page.page;
  send({ ...page, name: "page_view", fields: { page_referrer: referrer } });
}

const surfaces = new Set(["map", "directory", "species", "research", "support", "join", "report", "volunteer"]);
const outcomes = new Set(["found", "empty", "failed"]);
const errorJourneys = new Map([
  ["signup_request_failed", "email_updates"], ["sighting_failed", "sighting"],
  ["checkout_failed", "checkout"], ["volunteer_failed", "volunteer"],
]);

export function trackGoogleEvent(name: string, properties: Record<string, unknown> = {}, receipt?: string) {
  if (!mayMeasure()) return;
  const page = googlePage(location.pathname);
  if (!page) return;
  const fields: Record<string, string> = {};
  const surface = properties.surface;
  if (typeof surface === "string" && surfaces.has(surface)) fields.surface = surface;
  if (name === "zip_search_completed" || name === "species_search_completed") {
    fields.search_kind = name === "zip_search_completed" ? "county_or_zip" : "species";
    const outcome = properties.outcome;
    if (typeof outcome !== "string" || !outcomes.has(outcome)) return;
    fields.outcome = outcome;
    name = "catalog_search";
  } else if (errorJourneys.has(name)) {
    fields.journey = errorJourneys.get(name)!;
    name = "journey_error";
  } else if (name === "sighting_submitted" || name === "volunteer_submitted") {
    if (!receipt || !/^[a-z0-9-]{8,80}$/i.test(receipt)) return;
    const key = name + ":" + receipt;
    if (outcomeReceipts.has(key)) return;
    try {
      if (sessionStorage.getItem("isitusa.ga4.receipt." + key)) return;
      sessionStorage.setItem("isitusa.ga4.receipt." + key, "1");
    } catch { /* The in-memory guard still covers duplicate responses. */ }
    outcomeReceipts.add(key);
  } else if (!["county_selected", "evidence_opened", "source_opened", "signup_request_accepted"].includes(name)) {
    return;
  }
  syncGooglePage(location.pathname);
  send({ ...page, name, fields });
}
