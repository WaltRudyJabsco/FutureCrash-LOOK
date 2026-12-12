const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
const begin = source.indexOf("function setupQuickStart()"),
  end = source.indexOf("\nrefreshLibrary();", begin);
assert.ok(begin > 0 && end > begin);
function page({ standalone = true, saved = null, blocked = false } = {}) {
  const elements = new Map(),
    storage = new Map(saved ? [["mercury.mix.quick-start.v1", saved]] : []),
    calls = [];
  const document = { activeElement: null };
  function $(id) {
    if (!elements.has(id))
      elements.set(id, {
        hidden: true,
        attrs: {},
        listeners: {},
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        focus() {
          document.activeElement = this;
          calls.push("focus");
        },
        contains(el) {
          return el?.inside === this;
        },
        scrollIntoView() {
          calls.push("scroll");
        },
        addEventListener(k, f) {
          this.listeners[k] = f;
        },
        click() {
          this.onclick?.();
        },
      });
    return elements.get(id);
  }
  $("midi-open").onclick = () => calls.push("midi-dialog");
  $("moves-shortcut").onclick = () => calls.push("scratch-panel");
  const scope = {
    document,
    $,
    STANDALONE: standalone,
    localStorage: {
      getItem: (k) => {
        if (blocked) throw Error("blocked");
        return storage.get(k);
      },
      setItem: (k, v) => {
        if (blocked) throw Error("blocked");
        storage.set(k, v);
      },
    },
    openCrate: () => calls.push("crate"),
    studio: { show: (v) => calls.push(v) },
  };
  vm.createContext(scope);
  vm.runInContext(source.slice(begin, end), scope);
  return { $, scope, calls, storage, document };
}
const first = page();
assert.equal(first.$("quick-start").hidden, false);
assert.equal(
  first.calls.length,
  0,
  "no focus stealing, playback or device access on first visit",
);
first.$("quick-start-dismiss").click();
assert.equal(first.$("quick-start").hidden, true);
assert.equal(first.storage.get("mercury.mix.quick-start.v1"), "dismissed");
const returning = page({ saved: "dismissed" });
assert.equal(returning.$("quick-start").hidden, true);
returning.$("quick-start-open").click();
assert.equal(returning.$("quick-start").hidden, false);
assert.equal(
  returning.document.activeElement,
  returning.$("quick-start-dismiss"),
);
let escaped = false;
returning.$("quick-start").listeners.keydown({
  key: "Escape",
  preventDefault() {
    escaped = true;
  },
  stopPropagation() {},
});
assert.ok(escaped);
assert.equal(returning.$("quick-start").hidden, true);
assert.equal(
  page({ standalone: false }).$("quick-start").hidden,
  true,
  "existing Fabric users are not interrupted",
);
const blocked = page({ blocked: true });
assert.doesNotThrow(() => blocked.$("quick-start-dismiss").click());
for (const [id, expected] of [
  ["music", "crate"],
  ["scratch", "scratch-panel"],
  ["midi", "midi-dialog"],
]) {
  const p = page();
  p.$("quick-start-" + id).click();
  assert.equal(p.$("quick-start").hidden, true);
  assert.ok(p.calls.includes(expected));
}
console.log(
  "Quick start: first visit, remembered dismissal, manual reopen, Escape, no autoplay/permissions, blocked storage and three action paths passed",
);
