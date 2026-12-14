const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
const make = () => ({
  index: 0,
  track: { title: "Loaded" },
  cues: [1, 2, 3, 4],
  scratchSpans: [0.12, 0.25, 0.5, 1],
  scratchSlot: 2,
  cue: 3,
  marked: true,
  position: 6,
  playing: false,
  eraseCue: false,
});
const seeks = [],
  messages = [];
let deck = make();
const scope = {
  status: (text) => messages.push(text),
  renderCues() {},
  renderScratchMarks() {},
  draw() {},
  restoreScratchSettings() {},
  markSound(d, pos) {
    d.cues[d.scratchSlot] = pos;
    d.cue = pos;
    d.marked = true;
  },
  activeMove: null,
  stopMove() {
    scope.activeMove = null;
  },
  selectDeck() {},
  seek(d, point) {
    seeks.push(point);
    d.position = point;
  },
  audio: { ensure: async () => {}, send() {} },
  fail(error) {
    throw error;
  },
};
vm.createContext(scope);
vm.runInContext(
  source.slice(
    source.indexOf("function toggleCueErase("),
    source.indexOf("function renderCues("),
  ),
  scope,
);
(async () => {
  scope.toggleCueErase(deck);
  assert.equal(deck.eraseCue, true);
  scope.hotcue(deck, 3);
  await Promise.resolve();
  assert.deepEqual(deck.cues, [1, 2, 3, null]);
  assert.deepEqual(deck.scratchSpans, [0.12, 0.25, 0.5, null]);
  assert.equal(deck.cue, 3);
  assert.equal(deck.marked, true);
  assert.equal(deck.eraseCue, false);
  assert.equal(deck.playing, false);
  assert.equal(
    seeks.length,
    0,
    "erasing a filled hot cue must not jump or play",
  );
  scope.hotcue(deck, 0);
  await Promise.resolve();
  assert.deepEqual(seeks, [1]);
  assert.equal(
    deck.playing,
    true,
    "erase is one-shot; next normal hot cue still plays",
  );
  deck = make();
  scope.toggleCueErase(deck);
  scope.scratchMark(deck, 2);
  assert.deepEqual(deck.cues, [1, 2, null, 4]);
  assert.deepEqual(deck.scratchSpans, [0.12, 0.25, null, 1]);
  assert.equal(deck.marked, false);
  assert.equal(deck.cue, 6);
  assert.equal(deck.eraseCue, false);
  scope.scratchMark(deck, 2);
  assert.equal(deck.cues[2], 6, "cleared scratch mark can be saved again");
  deck = make();
  scope.scratchMark(deck, 1, true);
  assert.deepEqual(
    deck.cues,
    [1, null, 3, 4],
    "Shift-click remains individual clear",
  );
  deck = make();
  scope.toggleCueErase(deck);
  scope.toggleCueErase(deck);
  assert.equal(deck.eraseCue, false);
  assert.deepEqual(deck.cues, [1, 2, 3, 4], "cancelling never changes cues");
  deck = make();
  deck.cues[3] = null;
  scope.toggleCueErase(deck);
  scope.scratchMark(deck, 3);
  assert.equal(deck.cues[3], null, "erasing an empty slot must not save it");
  assert.equal(deck.eraseCue, false);
  const empty = { ...make(), track: null };
  scope.toggleCueErase(empty);
  assert.equal(empty.eraseCue, false);
  console.log(
    "Individual cue erasing: three good marks preserved, shared scratch/hot slots, no seek/play, one-shot reset, cancel, empty slot and Shift-click passed",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
