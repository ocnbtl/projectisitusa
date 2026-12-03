import assert from "node:assert/strict";
import { test } from "node:test";
import { afterProfileRender } from "../../src/lib/ui/profile-pageview";

test("pageviews use the committed public profile across same-template navigations", t => {
  let dataset = { profilePath: "/species/first", speciesId: "catalog-1" };
  let missing = false;
  let changed: (() => void) | undefined;
  const main = { get dataset() { return dataset; }, classList: { contains: () => missing } };
  const views: Array<string | undefined> = [];
  const record = (id?: string) => { views.push(id); };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: {}, querySelector: () => main } });
  Object.defineProperty(globalThis, "MutationObserver", { configurable: true, value: class {
    constructor(private callback: () => void) {}
    observe() { changed = this.callback; }
    disconnect() { changed = undefined; }
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, "document"); Reflect.deleteProperty(globalThis, "MutationObserver"); });
  afterProfileRender("/species/first", true, record);
  afterProfileRender("/species/second", true, record);
  changed?.();
  assert.deepEqual(views, ["catalog-1"]);
  dataset = { profilePath: "/species/second", speciesId: "catalog-2" };
  changed?.();
  changed?.();
  assert.deepEqual(views, ["catalog-1", "catalog-2"]);
  const cancel = afterProfileRender("/species/abandoned", true, record);
  cancel();
  changed?.();
  assert.equal(views.length, 2);
  missing = true;
  afterProfileRender("/species/untrusted-input", true, record);
  afterProfileRender("/research", false, record);
  assert.deepEqual(views, ["catalog-1", "catalog-2", undefined, undefined]);
});
