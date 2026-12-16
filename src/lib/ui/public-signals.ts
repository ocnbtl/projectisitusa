import { currentPublicView, track } from "./telemetry";

const excluded = "form, input, textarea, select, label, [contenteditable], [data-private], [role=dialog], iframe";
function protectedElement(target: EventTarget | null) {
  return target instanceof Element && !!target.closest(excluded);
}

export function observePublicSignals(path: string) {
  let previous: { control: Element; x: number; y: number; at: number; count: number } | undefined;
  let repeated = false;
  const reported = new Set<string>();
  const eligible = () => location.pathname === path && document.visibilityState === "visible"
    && !!currentPublicView() && !protectedElement(document.activeElement);

  const click = (e: MouseEvent) => {
    if (repeated) return;
    const prior = previous;
    previous = undefined;
    if (!e.isTrusted || e.button !== 0 || e.detail < 1 || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey ||
        !(e.target instanceof Element) || protectedElement(e.target) || !eligible()) return;
    const control = e.target.closest("a[href],button,[role=button]");
    if (!control || control.closest("[aria-disabled=true], [download], [disabled]")) return;
    const at = performance.now(), x = e.clientX, y = e.clientY;
    const near = prior && prior.control === control && at >= prior.at && at - prior.at < 1000
      && Math.abs(prior.x - x) + Math.abs(prior.y - y) < 30;
    const count = near ? prior.count + 1 : 1;
    if (count < 3) { previous = { control, x, y, at, count }; return; }
    repeated = true;
    track("$rageclick", {}, path);
  };

  const error = (e: ErrorEvent) => {
    // Sentry owns handled research, map asset and ZIP lookup failures.
    // No rejected promises, resource failures, extension code or raw strings.
    if (!e.isTrusted || e.target !== window || !e.filename || !eligible()) return;
    try {
      const script = new URL(e.filename);
      if (script.origin !== location.origin || !/^\/_next\/static\/chunks\/.+\.js$/.test(script.pathname)) return;
      const kind = e.error instanceof TypeError ? "TypeError" : e.error instanceof RangeError ? "RangeError"
        : e.error instanceof ReferenceError ? "ReferenceError" : e.error instanceof SyntaxError ? "SyntaxError" : "Error";
      if (reported.has(kind) || reported.size >= 3) return;
      reported.add(kind);
      track("$exception", { kind }, path);
    } catch { /* Invalid source. */ }
  };
  window.addEventListener("error", error);
  document.addEventListener("click", click, true);
  return () => {
    window.removeEventListener("error", error);
    document.removeEventListener("click", click, true);
  };
}
