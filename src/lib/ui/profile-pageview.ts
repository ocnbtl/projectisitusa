// A streamed navigation can expose the new pathname before its profile arrives.
// Only the server-rendered catalog entry supplies the public identifier.
export function afterProfileRender(path: string, profile: boolean, ready: (id?: string) => void) {
  const noop = () => {};
  if (!profile) { ready(); return noop; }
  const resolve = () => {
    const main = document.querySelector<HTMLElement>("main#main-content");
    if (main?.dataset.profilePath === path && main.dataset.speciesId) {
      ready(main.dataset.speciesId);
      return true;
    }
    if (main?.classList.contains("not-found-page")) { ready(); return true; }
    return false;
  };
  if (resolve()) return noop;
  const observer = new MutationObserver(() => { if (resolve()) observer.disconnect(); });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-profile-path", "data-species-id"] });
  return () => observer.disconnect();
}
