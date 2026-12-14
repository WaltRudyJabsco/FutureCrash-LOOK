const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
const fields = new Map();
const $ = (id) => {
  if (!fields.has(id)) fields.set(id, { value: 0 });
  return fields.get(id);
};
const makeDeck = (index) => ({
  index,
  duration: 0,
  cues: [null, null, null, null],
  scratchSpans: [null, null, null, null],
  scratchSlot: 0,
  ui: {
    querySelector() {
      return { value: 0, setAttribute() {} };
    },
    querySelectorAll() {
      return [];
    },
  },
});
const decks = [makeDeck(0), makeDeck(1)],
  key = "local:" + "a".repeat(64),
  messages = [];
const scope = {
  Blob,
  records: {
    ready: Promise.resolve(),
    files: new Map(),
    async cached(key) {
      return this.files.get(key);
    },
  },
  pendingLocalDecks: new Map(),
  audio: {
    ensure: async () => {},
    master: { gain: {} },
    smooth() {},
    send() {},
  },
  decks,
  selected: 0,
  D: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) },
  MercuryMoves: { MAX_FEEL: 0.05 },
  STANDALONE: true,
  $,
  persist() {},
  applyPrefs() {},
  applyFX() {},
  metadata() {},
  restoreScratchSettings() {},
  setSoundLength() {},
  renderScratchMarks() {},
  renderCues() {},
  updateGain() {},
  status: (x) => messages.push(x),
  stopDeck(d) {
    d.track = null;
    d.duration = 0;
  },
  seek(d, p) {
    d.position = p;
  },
  reverse(d) {
    d.reverse = true;
  },
  slip(d) {
    d.slip = true;
  },
  selectDeck(i) {
    scope.selected = i;
  },
  localTrack: (file) => ({ kind: "local", localName: file.name }),
  async load(deck, track) {
    deck.track = track;
    deck.duration = 10;
    deck.cues = [0, null, null, null];
    return true;
  },
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-session.js", "utf8"),
  scope,
);
vm.runInContext(
  source.slice(
    source.indexOf("function applyDeckState("),
    source.indexOf("function renderMoves()"),
  ),
  scope,
);
(async () => {
  const saved = {
    format: "mercury-mix-set",
    version: 1,
    selected: 1,
    decks: [
      {
        track: { kind: "local", localKey: key, localName: "record.wav" },
        bpm: 103,
        pitch: 7,
        position: 3,
        cues: [1, 2, null, 4],
        scratchSpans: [0.12, 0.25, null, 0.5],
        scratchSettings: [
          { release: "play", pace: 0.7, feel: 0.01 },
          null,
          null,
          null,
        ],
        scratchSlot: 1,
        cue: 2,
        recordNote: "project notes",
      },
      {},
    ],
    crossfade: 0.3,
  };
  await scope.openSet(new Blob([JSON.stringify(saved)]));
  assert.equal(
    scope.pendingLocalDecks.size,
    1,
    "empty decks do not become missing-record requests",
  );
  assert.equal(scope.pendingLocalDecks.get(0).cues[1], 2);
  assert.equal(scope.selected, 1);
  const file = { name: "record.wav" };
  scope.records.files.set(key, { file });
  await scope.openSet(new Blob([JSON.stringify(saved)]));
  assert.equal(scope.pendingLocalDecks.size, 0);
  assert.equal(decks[0].cues[1], 2);
  assert.equal(decks[0].scratchSlot, 1);
  assert.equal(decks[0].scratchSpans[3], 0.5);
  assert.equal(decks[0].scratchSettings[0].pace, 0.7);
  assert.equal(decks[0].scratchSettings[1], null);
  assert.equal(decks[0].recordNote, "project notes");
  assert.equal(decks[0].pitch, 7);
  assert.equal(decks[0].position, 3);
  // The same state application is used once a missing local file matches its fingerprint.
  scope.applyDeckState(decks[0], saved.decks[0]);
  assert.equal(decks[0].cues[3], 4);
  console.log(
    "Set restoration: missing originals retain cues for relinking, cached audio restores all deck state, empty decks stay empty and selected MIDI target is restored",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
