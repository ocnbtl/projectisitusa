"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { usePathname } from "next/navigation";
import { ANALYTICS_CHOICE_EVENT, analyticsChoice, geoipChoice, analyticsRoute, forgetPublicView, participationDestination, privacySignal, replayChoice, heatmapChoice, setAnalyticsChoice, track, type AnalyticsChoice } from "@/lib/ui/telemetry";
import { stopOptionalCapture, syncReplay } from "@/lib/ui/session-replay";
import { googleAnalyticsChoice, googleMeasurementConfigured, measurementPolicyHardBlocked, resolveGoogleAnalyticsDefault, setGoogleAnalyticsChoice, syncGooglePage } from "@/lib/ui/google-measurement";
import { optionalAnalyticsExcluded } from "@/lib/ui/analytics-privacy";
import { observePublicSignals } from "@/lib/ui/public-signals";
import { afterProfileRender } from "@/lib/ui/profile-pageview";
import styles from "./analytics-consent.module.css";

export function PrivacyChoicesButton({ className }: { className?: string }) {
  return <a href="/privacy#privacy-choices" className={className}>Your Privacy Choices</a>;
}

export function SiteAnalytics() {
  const pathname = usePathname();
  const [choice, setChoice] = useState<AnalyticsChoice | null>(null);
  const [revision, setRevision] = useState(0);
  const visit = useRef<{ path: string; started: number; left: boolean } | null>(null);
  const documentPage = useRef<string | null>(null);
  const documentChanged = useRef(false);
  useEffect(() => {
    if (documentPage.current === null) documentPage.current = pathname;
    else if (documentPage.current !== pathname) documentChanged.current = true;
  }, [pathname]);
  const reportVital = useCallback((metric: { name: string; value: number }) => {
    // Web Vitals describe a document, not subsequent client-side routes.
    // Send values only: no DOM elements, resource URLs, or attribution payloads.
    if (documentChanged.current || location.pathname !== documentPage.current) return;
    if (["LCP", "INP", "CLS"].includes(metric.name)) {
      track("$web_vitals", { ["$web_vitals_" + metric.name + "_value"]: metric.value });
    }
  }, []);
  useReportWebVitals(reportVital);
  const privatePage = analyticsRoute(pathname) === null;
  useEffect(() => {
    const sync = () => {
      // Abort queued/in-flight visual data synchronously, including another tab.
      stopOptionalCapture();
      const current = analyticsChoice();
      if (current === "no") forgetPublicView();
      setChoice(current);
      syncGooglePage(location.pathname);
      setRevision(n => n + 1);
    };
    sync(); window.addEventListener(ANALYTICS_CHOICE_EVENT, sync); window.addEventListener("storage", sync);
    return () => { window.removeEventListener(ANALYTICS_CHOICE_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  useLayoutEffect(() => { syncGooglePage(pathname); }, [pathname]);
  useEffect(() => {
    const check = resolveGoogleAnalyticsDefault({ settingsOnly: pathname === "/privacy" });
    if (!check) return;
    let current = true;
    void check.then(() => {
      if (!current) return;
      syncGooglePage(location.pathname);
      window.dispatchEvent(new Event(ANALYTICS_CHOICE_EVENT));
    });
    return () => { current = false; };
  }, [pathname]);
  // Stop before observers can snapshot a newly rendered private/form route.
  useLayoutEffect(() => {
    void syncReplay();
    const stopBeforeNavigation = () => stopOptionalCapture();
    const navigation = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link) return;
      stopBeforeNavigation();
      if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented || !event.isTrusted ||
          link.closest("form, [contenteditable], [data-private], [role=dialog]") || link.hasAttribute("download")) return;
      const destination = participationDestination(link.href, location.origin);
      if (destination && analyticsRoute(location.pathname) && analyticsRoute(location.pathname) !== "/not-found")
        track("participation_clicked", { destination });
    };
    document.addEventListener("click", navigation, true);
    window.addEventListener("popstate", stopBeforeNavigation);
    window.addEventListener("pagehide", stopBeforeNavigation);
    window.addEventListener("hashchange", stopBeforeNavigation);
    return () => { stopOptionalCapture(); document.removeEventListener("click", navigation, true); window.removeEventListener("popstate", stopBeforeNavigation); window.removeEventListener("pagehide", stopBeforeNavigation); window.removeEventListener("hashchange", stopBeforeNavigation); };
  }, [pathname, revision]);
  useEffect(() => {
    if (choice !== "yes" || privatePage) { visit.current = null; return; }
    const stopSignals = observePublicSignals(pathname);
    let cancelPending = () => {};
    const start = () => {
      cancelPending();
      if (!visit.current || visit.current.path !== pathname || visit.current.left) {
        cancelPending = afterProfileRender(pathname, analyticsRoute(pathname) === "/species/[species]", speciesId => {
          if (location.pathname !== pathname) return;
          track("$pageview", speciesId ? { species_id: speciesId } : {}, pathname);
          visit.current = { path: pathname, started: Date.now(), left: false };
        });
      }
    };
    start();
    const leave = () => {
      const current = visit.current;
      if (!current || current.path !== pathname || current.left) return;
      current.left = true;
      track("$pageleave", {
        $prev_pageview_pathname: pathname,
        $prev_pageview_duration: Math.min(86400, Math.max(0, (Date.now() - current.started) / 1000)),
      }, pathname);
    };
    const hide = () => { cancelPending(); flush(); leave(); };
    const show = (event: PageTransitionEvent) => { if (event.persisted) start(); };
    let lastActivity = Date.now(), seconds = 0, ticks = 0;
    const depths = new Set<number>();
    const active = () => { lastActivity = Date.now(); };
    const flush = () => { if (seconds) { track("page_engagement", { active_seconds: Math.min(60, seconds) }, pathname); seconds = 0; } };
    const scroll = () => {
      active();
      const travel = document.documentElement.scrollHeight - innerHeight;
      if (travel < 100) return;
      const depth = Math.min(100, Math.floor(scrollY / travel * 100));
      for (const milestone of [25, 50, 75, 100]) if (depth >= milestone && !depths.has(milestone)) { depths.add(milestone); track("scroll_depth", { depth: milestone }); }
    };
    const visibility = () => { if (document.visibilityState === "hidden") flush(); else active(); };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActivity < 60000) seconds += 5;
      if (++ticks % 6 === 0) flush();
      if (ticks % 12 === 0 && document.visibilityState === "visible" && Date.now() - lastActivity < 60000) track("site_active");
    }, 5000);
    window.addEventListener("pagehide", hide); window.addEventListener("pageshow", show);
    window.addEventListener("pointerdown", active, { passive: true }); window.addEventListener("keydown", active); window.addEventListener("scroll", scroll, { passive: true }); document.addEventListener("visibilitychange", visibility);
    return () => { stopSignals(); cancelPending(); flush(); if (location.pathname !== pathname) leave(); window.removeEventListener("pagehide", hide); window.removeEventListener("pageshow", show); clearInterval(timer); window.removeEventListener("pointerdown", active); window.removeEventListener("keydown", active); window.removeEventListener("scroll", scroll); document.removeEventListener("visibilitychange", visibility); };
  }, [pathname, choice, privatePage]);
  return null;
}

export function PrivacyControls() {
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const sync = () => { setReady(true); setVersion(v => v + 1); };
    const check = resolveGoogleAnalyticsDefault({ settingsOnly: true });
    let active = true;
    if (check) void check.then(() => { if (active) sync(); }); else sync();
    window.addEventListener(ANALYTICS_CHOICE_EVENT, sync);
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      active = false;
      window.removeEventListener(ANALYTICS_CHOICE_EVENT, sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);
  void version;
  const save = (choices: PrivacyPreferences, changed: keyof PrivacyPreferences | "all") => {
    const allOff = changed === "all";
    const blocked = privacySignal() || optionalAnalyticsExcluded() || measurementPolicyHardBlocked();
    const currentSite = analyticsChoice() === "yes";
    // A rendered checkbox can be older than a withdrawal in another tab.
    if (!allOff && (blocked || (changed === "geoip" && !currentSite))) {
      setVersion(v => v + 1);
      return;
    }
    const site = !allOff && (changed === "site" ? choices.site : currentSite);
    const replay = !allOff && (changed === "replay" ? choices.replay : replayChoice());
    const heatmaps = !allOff && (changed === "heatmaps" ? choices.heatmaps === true : heatmapChoice());
    const geoip = allOff || (changed === "site" && !site) ? false
      : changed === "geoip" ? choices.geoip : undefined;
    if (allOff) setGoogleAnalyticsChoice(false);
    else if (changed === "google" && choices.google !== undefined) setGoogleAnalyticsChoice(choices.google);
    setAnalyticsChoice(site ? "yes" : "no", replay, heatmaps, geoip, changed === "replay" && replay);
    stopOptionalCapture();
    syncGooglePage(location.pathname);
    setMessage("The checkboxes above show your current settings for this tab.");
  };
  return <section id="privacy-choices" className={styles.notice} aria-labelledby="privacy-choices-title" data-private>
    <h2 id="privacy-choices-title">Your Privacy Choices</h2>
    <p>Choose which services to allow. If your browser can’t save your choices, you may need to set them again on your next visit.</p>
    <p>If you saved an earlier choice to allow replay, it still covers only About, Brand, Approach, Data sources and Credits. To include the new pages, turn replay off and back on. If you turned it off, it stays off.</p>
    {!ready ? <p role="status">Checking your saved choices...</p> : <PrivacyNotice initialSite={analyticsChoice()==="yes"} initialGeoip={geoipChoice()} initialReplay={replayChoice()} initialHeatmaps={heatmapChoice()} google={googleMeasurementConfigured?googleAnalyticsChoice():undefined} googleChecking={false} browserSignal={privacySignal() || optionalAnalyticsExcluded() || measurementPolicyHardBlocked()} onDismiss={()=>{}} onSave={save}/>}
    <p role="status" aria-live="polite">{message}</p>
    <noscript>Optional analytics cannot run without JavaScript.</noscript>
  </section>;
}

type PrivacyPreferences = { site: boolean; geoip?: boolean; google?: boolean; replay: boolean; heatmaps?: boolean };

// Shared with the synthetic preview. This is an inline section, never a dialog.
export function PrivacyNotice({initialSite,initialGeoip=false,initialReplay,initialHeatmaps=false,google,googleChecking,browserSignal,onSave}: {
  initialSite:boolean; initialGeoip?:boolean; initialReplay:boolean; initialHeatmaps?:boolean; google?:boolean; googleChecking:boolean;
  browserSignal:boolean; onDismiss:()=>void; onSave:(choices:PrivacyPreferences, changed:keyof PrivacyPreferences | "all")=>void;
}) {
  const geoipHelp = useId();
  const canChooseGeoip = initialSite && !browserSignal && !googleChecking;
  return <div className={styles.controls}>
    {browserSignal && <p>A privacy signal or staff exclusion keeps optional analytics and replay off in this browser.</p>}
    <fieldset disabled={browserSignal || googleChecking}>
      <legend>Optional measurement</legend>
      {google!==undefined && <label className={styles.option}><input type="checkbox" checked={!browserSignal && google} onChange={e=>onSave({site:initialSite,replay:initialReplay,heatmaps:initialHeatmaps,google:e.target.checked}, "google")}/><span>Google Analytics<small>Counts visits and public browsing actions.</small></span></label>}
      <label className={styles.option}><input type="checkbox" checked={!browserSignal && initialSite} onChange={e=>onSave({site:e.target.checked,replay:initialReplay,heatmaps:initialHeatmaps,geoip:e.target.checked ? undefined : false}, "site")}/><span>Site analytics<small>Counts visits, return visits, repeated clicks and script errors. Our host can estimate your city, region and country from your connection.</small></span></label>
      <label className={styles.option}>
        <input type="checkbox" aria-labelledby={geoipHelp + "-name"} aria-describedby={geoipHelp}
          disabled={!canChooseGeoip} checked={canChooseGeoip && initialGeoip}
          onChange={e => onSave({site:initialSite, replay:initialReplay, heatmaps:initialHeatmaps, geoip:e.target.checked}, "geoip")} />
        <span><span id={geoipHelp + "-name"}>PostHog location estimates</span>
          <small id={geoipHelp}>
            Off by default. On eligible public page views, PostHog uses your IP address to estimate your area and approximate coordinates, then discards the address. No GPS is involved.
            {!initialSite && !browserSignal && !googleChecking && " Turn on Site analytics first to use this option."}
          </small>
        </span>
      </label>
      <label className={styles.option}><input type="checkbox" checked={!browserSignal && initialReplay} onChange={e=>onSave({site:initialSite,replay:e.target.checked,heatmaps:initialHeatmaps}, "replay")}/><span>Masked session replay<small>Shows a simplified view of selected public pages, including which species profiles you open. We skip maps, searches and forms. With site analytics on, we can link a recording to your visit, browser ID and approximate area.</small></span></label>
      <label className={styles.option}><input type="checkbox" checked={!browserSignal && initialHeatmaps} onChange={e=>onSave({site:initialSite,replay:initialReplay,heatmaps:e.target.checked}, "heatmaps")}/><span>Heatmaps<small>Counts pointer positions on About, Brand and Approach, without text or element identifiers.</small></span></label>
    </fieldset>
    <div className={styles.actions}><button type="button" onClick={()=>onSave({site:false,replay:false,heatmaps:false,google:false,geoip:false}, "all")}>Turn all off</button></div>
  </div>;
}
