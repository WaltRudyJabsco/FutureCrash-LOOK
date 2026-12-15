const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  storage = new Map();
const element = () => ({
  value: "",
  checked: false,
  textContent: "",
  append() {},
  replaceChildren() {},
  addEventListener() {},
  showModal() {},
});
let requests = 0;
const port = {
  id: "device",
  manufacturer: "Maker",
  name: "Pads",
  state: "connected",
};
const access = { inputs: new Map([["device", port]]) };
const scope = {
  document: {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, element());
      return fields.get(id);
    },
    createElement: element,
  },
  window: { addEventListener() {} },
  isSecureContext: true,
  localStorage: {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
  },
  navigator: {
    requestMIDIAccess: async (options) => {
      requests++;
      assert.equal(options.sysex, false);
      return access;
    },
  },
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-midi.js", "utf8"),
  scope,
);
const { decode, MercuryMidi } = scope.MercuryMidi;
assert.equal(decode([0x90, 60, 0]).type, "off");
assert.equal(decode([0x80, 60, 20]).type, "off");
assert.equal(decode([0xf8]), null);
assert.equal(decode([0xf0, 1, 2]), null);
assert.equal(decode([0x90, 128, 1]), null);
(async () => {
  const hits = [],
    releases = [],
    fades = [];
  let panics = 0;
  const api = {
    actions: [
      { id: "scratch:a", name: "Baby" },
      { id: "sample:0", name: "Pad 1" },
      { id: "fader", name: "Fader" },
    ],
    bindingsChanged: (rows) => {
      api.visibleBindings = rows;
    },
    ensure: async () => {},
    trigger: (...args) => hits.push(args),
    release: (key) => releases.push(key),
    panic: () => panics++,
    fader: (x) => fades.push(x),
  };
  const midi = new MercuryMidi(api);
  assert.equal(requests, 0, "MIDI permission must be opt-in");
  await midi.enable();
  assert.equal(requests, 1);
  midi.select("device");
  function learn(action, data) {
    fields.get("midi-action").value = action;
    fields.get("midi-learn").onclick();
    midi.receive(data);
  }
  scope.document.getElementById("midi-label").value = "A · 4";
  learn("sample:0", [0x90, 36, 100]);
  assert.equal(midi.bindings[0].label, "A · 4");
  assert.equal(api.visibleBindings[0].label, "A · 4");
  assert.equal(fields.get("midi-label").value, "");
  assert.equal(hits.length, 0, "learning must not fire the action");
  midi.receive([0x90, 36, 100]);
  midi.receive([0x90, 36, 100]);
  assert.equal(
    hits.length,
    2,
    "drum note-ons can retrigger samples even without intervening note-offs",
  );
  midi.receive([0x91, 36, 100]);
  assert.equal(hits.length, 2, "channels are distinct");
  learn("fader", [0xb1, 7, 64]);
  midi.receive([0xb1, 7, 127]);
  midi.receive([0xb1, 7, 0]);
  assert.deepEqual(fades, [1, 0]);
  learn("scratch:a", [0x92, 40, 100]);
  midi.receive([0x92, 40, 100]);
  assert.equal(hits.at(-1)[2], false, "one phrase is the default");
  fields.get("midi-hold").checked = true;
  midi.receive([0x92, 40, 100]);
  const count = hits.length;
  midi.receive([0x92, 40, 100]);
  assert.equal(hits.length, count, "held note repeats are ignored");
  midi.receive([0x92, 40, 0]);
  assert.equal(releases.at(-1), "midi:2:40");
  midi.receive([0x92, 40, 100]);
  port.state = "disconnected";
  midi.inputs();
  assert.equal(midi.port, null);
  assert.ok(panics > 0);
  assert.match(fields.get("midi-status").textContent, /disconnected/);
  port.state = "connected";
  midi.select("device");
  assert.equal(
    midi.bindings.length,
    3,
    "controller profile reloads saved mappings",
  );
  assert.equal(
    midi.bindings.find((row) => row.action === "sample:0").label,
    "A · 4",
    "hardware labels survive reconnect",
  );
  midi.receive([0xb0, 123, 0]);
  midi.disable();
  assert.equal(port.onmidimessage, null);
  assert.equal(midi.access, null);
  console.log(
    "MIDI: opt-in/no SysEx, learn consumption, sample retriggers, channel isolation, CC scaling, scratch hold/release, disconnect and saved profiles passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
// Verify the adapter dispatches into the real mixer command functions.
(async () => {
  const calls = [];
  let api;
  const scope = {
    MercuryMidi: {
      MercuryMidi: class {
        constructor(value) {
          api = value;
        }
      },
    },
    MercurySampler: { PAD_COUNT: 16 },
    MercuryMoves: {
      moves: [{ key: "a", name: "Baby" }],
      byKey: (key) => ({ key }),
    },
    audio: { ensure: async () => {} },
    startMove: async (...args) => calls.push(["scratch", ...args]),
    releaseMove: (key) => calls.push(["release", key]),
    pads: {
      midiPress: async (i, key, intensity) =>
        calls.push(["sample", i, key, intensity]),
      midiRelease: (key, cancel) => calls.push(["sample-release", key, cancel]),
    },
    prefs: { scratchRelease: "finish" },
    studio: {
      ensure: async () => {},
      ctx: { currentTime: 0 },
      record: async () => calls.push(["tape-record"]),
      hit: (row, at, intensity) => calls.push(["drum-hit", row, intensity]),
    },
    dub: (deck) => calls.push(["dub", deck.index]),
    slip: (deck) => calls.push(["slip", deck.index]),
    reverse: (deck) => calls.push(["reverse", deck.index]),
    cycleSoundLength: () => calls.push(["length"]),
    markSoundHere: () => calls.push(["mark-here"]),
    cycleScratchRelease: () => calls.push(["release-mode"]),
    selectDeck: (i) => calls.push(["deck", i]),
    scratchMark: (deck, i, clear = false) => calls.push(["mark", i, clear]),
    toggleCueErase: (deck) => calls.push(["erase-cue", deck.index]),
    play: async (deck) => calls.push(["play", deck]),
    decks: [{ index: 0 }, { index: 1 }],
    selected: 0,
    projectBusy: false,
    activeMove: { key: "midi:0:36" },
    stopMove: () => calls.push(["stop"]),
    crossfade: 0,
    updateGain: () => calls.push(["gain"]),
  };
  vm.createContext(scope);
  const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
  const start = source.lastIndexOf("const midi =");
  const end = source.indexOf("\nconst studio =", start);
  vm.runInContext(source.slice(start, end), scope);
  await api.trigger("scratch:a", "midi:0:36", false);
  assert.equal(calls[0][0], "scratch");
  assert.deepEqual(calls[1], ["release", "midi:0:36"]);
  await api.trigger("sample:7", "midi:0:37", false);
  assert.deepEqual(calls.at(-1), ["sample", 7, "midi:0:37", 1]);
  api.release("midi:0:37");
  assert.ok(calls.some((c) => c[0] === "sample-release" && c[2] === false));
  for (const name of ["dub", "slip", "reverse"]) {
    scope.selected = 1;
    await api.trigger(name, "midi:0:39", false);
    assert.deepEqual(calls.at(-1), [name, 1]);
  }
  await api.trigger("studio:record", "midi:0:45", false);
  assert.deepEqual(calls.at(-1), ["tape-record"]);
  await api.trigger("drum:2", "midi:0:46", false);
  assert.deepEqual(calls.at(-1), ["drum-hit", 2, 1]);
  await api.trigger("scratch:a", "midi:0:40", true, 0.25);
  assert.equal(calls.at(-1).at(-1), 0.25);
  await api.trigger("sample:0", "midi:0:40", false, 0.3);
  assert.equal(calls.at(-1).at(-1), 0.3);
  await api.trigger("drum:0", "midi:0:40", false, 0.4);
  assert.equal(calls.at(-1).at(-1), 0.4);
  await api.trigger("mark-here", "midi:0:39", false);
  assert.deepEqual(calls.at(-1), ["mark-here"]);
  await api.trigger("length", "midi:0:39", false);
  assert.deepEqual(calls.at(-1), ["length"]);
  await api.trigger("release", "midi:0:39", false);
  assert.deepEqual(calls.at(-1), ["release-mode"]);
  await api.trigger("cross:0.5", "midi:0:39", false);
  assert.equal(scope.crossfade, 0.5);
  scope.prefs.scratchRelease = "play";
  assert.equal(api.holdScratch(), true);
  await api.trigger("mark:3", "midi:0:38", false);
  assert.deepEqual(calls.at(-1), ["mark", 3, false]);
  await api.trigger("erase-cue", "midi:0:38", false);
  assert.deepEqual(calls.at(-1), ["erase-cue", 1]);
  scope.decks[1].scratchSlot = 2;
  await api.trigger("clear-mark", "midi:0:38", false);
  assert.deepEqual(calls.at(-1), ["mark", 2, true]);
  api.fader(1);
  assert.equal(scope.crossfade, 1);
  assert.equal(scope.activeMove.manualFader, true);
  api.panic();
  assert.deepEqual(calls.at(-1), ["stop"]);
  console.log(
    "MIDI mixer dispatch: scratch, note release, sample, mark, crossfader and panic passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
