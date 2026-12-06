const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
const fields = new Map();
const element = () => ({
  classes: new Set(),
  attributes: {},
  setAttribute(k, v) {
    this.attributes[k] = v;
  },
  classList: { toggle() {} },
});
for (const id of ["move-pads", "sample-pads", "pad-layout"]) {
  const el = element();
  el.classList.toggle = (key, on) =>
    on ? el.classes.add(key) : el.classes.delete(key);
  fields.set(id, el);
}
const buttons = [{ dataset: { move: "baby" } }, { dataset: { sample: "0" } }];
for (const button of buttons) {
  button.append = (hint) => (button.hint = hint);
  button.querySelector = () =>
    button.hint ? { remove: () => delete button.hint } : null;
}
const scope = {
  prefs: { padLayout: "grid" },
  $: (id) => fields.get(id),
  currentMidiBindings: [
    { action: "scratch:a", label: "A · 4", channel: 0, number: 42 },
    { action: "sample:0", channel: 1, number: 50 },
  ],
  MercuryMoves: { byId: () => ({ key: "a" }) },
  document: { querySelectorAll: () => buttons, createElement: () => ({}) },
};
vm.createContext(scope);
vm.runInContext(
  source.slice(
    source.indexOf("function renderPadLayout("),
    source.indexOf("function applyPrefs("),
  ),
  scope,
);
scope.renderPadLayout();
assert.ok(fields.get("move-pads").classes.has("pad-grid"));
assert.ok(fields.get("sample-pads").classes.has("pad-grid"));
assert.equal(fields.get("pad-layout").attributes["aria-pressed"], "true");
scope.renderMidiHints();
assert.equal(buttons[0].hint.textContent, "A · 4");
assert.equal(buttons[1].hint.textContent, "Ch 2 · 50");
scope.currentMidiBindings = [];
scope.renderMidiHints();
assert.equal(buttons[0].hint, undefined);
assert.equal(buttons[1].hint, undefined);
scope.prefs.padLayout = "keyboard";
scope.renderPadLayout();
assert.equal(fields.get("pad-layout").attributes["aria-pressed"], "false");
assert.equal(fields.get("move-pads").classes.size, 0);
// Exercise the exact sound-mark action, preserving whichever of four slots is selected.
const markCalls = [];
const markScope = {
  selected: 1,
  decks: [
    {},
    { track: { title: "Deck B" }, position: 12.34, cue: 0, scratchSlot: 3 },
  ],
  stopMove() {},
  status() {},
  markSound: (deck, pos) => {
    markCalls.push([deck.scratchSlot, pos]);
    deck.cue = pos;
  },
  preciseTime: String,
  $: () => ({}),
};
vm.createContext(markScope);
vm.runInContext(
  source.slice(
    source.indexOf("function markSoundHere("),
    source.indexOf('$("mark-sound").onclick'),
  ),
  markScope,
);
markScope.markSoundHere();
assert.deepEqual(markCalls, [[3, 12.34]]);
console.log(
  "Pad layout: reversible shared geometry, safe controller labels, disconnect cleanup and current-position/current-slot marking passed",
);
