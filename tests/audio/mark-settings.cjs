const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
const fields = Object.fromEntries(
  [
    "move-span",
    "move-release",
    "move-pace",
    "move-feel",
    "move-feel-value",
  ].map((id) => [id, { value: "0.25" }]),
);
const deck = {
  track: {},
  duration: 10,
  position: 2,
  cues: [null, null, null, null],
  scratchSpans: [null, null, null, null],
  scratchSlot: 0,
  marked: false,
};
const scope = {
  $: (id) => fields[id],
  decks: [deck],
  selected: 0,
  prefs: { scratchRelease: "finish", feel: 0 },
  activeMove: null,
  D: { clamp: (n, a, b) => Math.max(a, Math.min(b, n)) },
  renderCues() {},
  renderScratchMarks() {},
  draw() {},
  status() {},
  persist() {},
  updatePaceLabel() {},
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-session.js", "utf8"),
  scope,
);
function take(start, end) {
  vm.runInContext(
    source.slice(
      source.indexOf(start),
      source.indexOf(end, source.indexOf(start)),
    ),
    scope,
  );
}
take("function rememberScratchSettings(", "function setSoundLength(");
scope.setSoundLength = (n) => {
  if (Number.isFinite(n)) fields["move-span"].value = String(n);
};
take("function markSound(", "function hotcue(");
fields["move-pace"].value = "0.7";
scope.markSound(deck, 1);
scope.scratchMark(deck, 1);
fields["move-span"].value = "0.5";
fields["move-pace"].value = "1.3";
scope.prefs.scratchRelease = "play";
scope.prefs.feel = 0.05;
scope.rememberScratchSettings();
deck.scratchSpans[1] = 0.5;
scope.scratchMark(deck, 0);
assert.equal(fields["move-span"].value, "0.25");
assert.equal(fields["move-pace"].value, 0.7);
assert.equal(scope.prefs.scratchRelease, "finish");
assert.equal(scope.prefs.feel, 0);
scope.scratchMark(deck, 1);
assert.equal(fields["move-span"].value, "0.5");
assert.equal(scope.prefs.pace, 1.3);
assert.equal(scope.prefs.scratchRelease, "play");
assert.equal(scope.prefs.feel, 0.05);
take("function cycleScratchRelease(", "function bend(");
scope.cycleScratchRelease();
assert.equal(deck.scratchSettings[1].release, "finish");
assert.equal(deck.scratchSettings[0].release, "finish");
const original = JSON.stringify(deck.scratchSettings[0]);
scope.scratchMark(deck, 1, true);
assert.equal(deck.scratchSettings[1], null);
assert.equal(JSON.stringify(deck.scratchSettings[0]), original);
// Record defaults and projects use the same validated snapshot; legacy marks leave controls alone.
const S = scope.MercurySession,
  saved = S.marks(JSON.parse(JSON.stringify(deck)), 10);
assert.deepEqual(saved.scratchSettings[0], deck.scratchSettings[0]);
assert.equal(S.marks({}).scratchSettings[0], null);
deck.scratchSettings = null;
scope.prefs.feel = 0.03;
scope.restoreScratchSettings(deck);
assert.equal(scope.prefs.feel, 0.03);
assert.equal(S.scratchSettings({ pace: 9, feel: 9, release: "bad" }).pace, 1.5);
assert.equal(S.scratchSettings({ pace: 9, feel: 9 }).feel, 0.05);
console.log(
  "Per-mark performance: independent snapshots, selection restore, MIDI release cycle, individual erase, defaults round trip, legacy compatibility and validation passed",
);
