import { analyticsChoice, analyticsRoute } from "./telemetry";

const ingestion = "https://o4510917263032320.ingest.us.sentry.io";
const dsn = "https://4b52b6f990ace62ac853e441bedb7942@o4510917263032320.ingest.us.sentry.io/4512531776405504";
const messages = {
  "dataset-load": "Public map or species dataset could not be loaded",
  "dataset-integrity": "Public map or species dataset failed verification",
  "zip-service": "ZIP lookup service could not return a result",
  "zip-response": "ZIP lookup service returned an invalid result",
  "research-manifest": "Research release manifest could not be loaded or verified",
  "research-artifact": "Research data file could not be loaded or verified",
  "research-missing": "Research release is missing a required data file",
} as const;
const reported = new Set<keyof typeof messages>();

export function reportPublicDataFailure(signal: keyof typeof messages): void {
  try {
    if (typeof window === "undefined" || location.origin !== "https://isitusa.com" ||
        navigator.onLine === false || reported.has(signal) || analyticsChoice() !== "yes") return;
    const route = analyticsRoute(location.pathname);
    if (!route || route === "/not-found") return;
    const id = crypto.randomUUID().replaceAll("-", "");
    const now = new Date();
    const commit = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA;
    const event = {
      event_id: id, timestamp: now.getTime() / 1000, platform: "javascript",
      environment: "production", level: "error", message: messages[signal],
      fingerprint: ["isitusa", signal], tags: { component: signal.startsWith("research-") ? "research-snapshot" : signal.startsWith("zip-") ? "zip-lookup" : "public-dataset", signal },
      ...(commit && /^[a-f0-9]{40}$/.test(commit) ? { release: commit } : {}),
    };
    const body = [JSON.stringify({ event_id: id, dsn, sent_at: now.toISOString() }),
      '{"type":"event"}', JSON.stringify(event)].join("\n");
    reported.add(signal);
    void fetch(ingestion + "/api/4512531776405504/envelope/", {
      method: "POST", body, credentials: "omit", referrerPolicy: "no-referrer",
      keepalive: true, redirect: "error",
    }).catch(() => undefined);
  } catch { /* Monitoring must never interrupt the map or research views. */ }
}
