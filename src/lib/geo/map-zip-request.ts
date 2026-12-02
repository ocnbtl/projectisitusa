import { reportPublicDataFailure } from "../ui/public-data-failure-reporting";

type ZipResult = { ok: true; data: { countyName: string; countyFips: string } } | { ok: false; message: string };
const fallback = "ZIP lookup failed. Try county search.";

export async function lookupMapZip(zip: string, signal: AbortSignal, request = fetch, timeoutMs = 15000): Promise<ZipResult> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const combined = AbortSignal.any([signal, deadline]);
  let failure: "zip-service" | "zip-response" | null = "zip-service";
  try {
    combined.throwIfAborted();
    const response = await request("/api/lookup/zip", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ zip }), signal: combined,
    });
    combined.throwIfAborted();
    if (response.status >= 500) {
      reportPublicDataFailure("zip-service");
    }
    // Client errors include ordinary invalid and unmatched ZIPs.
    failure = response.ok ? "zip-response" : null;
    const payload = await response.json();
    combined.throwIfAborted();
    if (!response.ok) return { ok: false, message: typeof payload?.message === "string" ? payload.message : fallback };
    if (payload?.ok === false && typeof payload.message === "string") return { ok: false, message: payload.message };
    const data = payload?.data;
    if (payload?.ok !== true || typeof data?.countyName !== "string" || !data.countyName.trim() ||
        typeof data.countyFips !== "string" || !/^\d{5}$/.test(data.countyFips)) {
      throw new Error("ZIP lookup service returned an invalid result.");
    }
    return { ok: true, data: { countyName: data.countyName, countyFips: data.countyFips } };
  } catch (error) {
    if (!signal.aborted && failure) reportPublicDataFailure(deadline.aborted ? "zip-service" : failure);
    throw error;
  }
}
