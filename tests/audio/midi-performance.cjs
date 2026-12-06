const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const elements = new Map();
const element = () => ({
  value: "",
  checked: false,
  textContent: "",
  append() {},
  replaceChildren() {},
  addEventListener() {},
  setAttribute() {},
});
let Deck, sampler;
const scope = {
  document: {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element,
  },
  window: { addEventListener() {} },
  isSecureContext: true,
  localStorage: {
    getItem() {
      return null;
    },
    setItem() {},
  },
  sampleRate: 48000,
  Float32Array,
  Math,
  AudioWorkletProcessor: class {
    constructor() {
      this.port = {
        postMessage: (data) => {
          if (data.type === "capture-complete") sampler.receive(source, data);
        },
      };
    }
  },
  registerProcessor: (_, value) => (Deck = value),
};
vm.createContext(scope);
for (const file of ["sampler", "worklet", "midi"])
  vm.runInContext(
    fs.readFileSync("signal-window/mercury-mix-" + file + ".js", "utf8"),
    scope,
  );
const worklet = new Deck();
const source = {
  index: 0,
  track: { title: "Real PCM test" },
  nodes: {
    source: {
      port: { postMessage: (data) => worklet.port.onmessage({ data }) },
    },
  },
};
const pcm = Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i * 0.05));
worklet.port.onmessage({
  data: { type: "load", left: pcm, right: pcm, rate: 48000 },
});
worklet.port.onmessage({ data: { type: "play", value: true } });
sampler = Object.assign(Object.create(scope.MercurySampler.prototype), {
  slots: Array(8).fill(null),
  down: new Set(),
  midiDown: new Map(),
  restored: true,
  ready: Promise.resolve(),
  serial: 0,
  capture: null,
  erase: false,
  decks: [source],
  selected: () => 0,
  context: () => null,
  ensure: async () => {},
  render() {},
  store: async () => {},
  status() {},
});
const input = { id: "ep", name: "EP-40", state: "connected" };
scope.navigator = {
  requestMIDIAccess: async () => ({ inputs: new Map([["ep", input]]) }),
};
const midi = new scope.MercuryMidi.MercuryMidi({
  actions: [
    { id: "sample:0", name: "Sample 1" },
    { id: "scratch:a", name: "Baby" },
  ],
  ensure: async () => {},
  trigger: async (action, token) => sampler.midiPress(0, token),
  release: (token, cancel) => sampler.midiRelease(token, cancel),
  panic() {},
});
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const run = () =>
  worklet.process([], [[new Float32Array(128), new Float32Array(128)]]);
(async () => {
  await midi.enable();
  midi.select("ep");
  elements.get("midi-action").value = "sample:0";
  elements.get("midi-learn").onclick();
  midi.receive([0x90, 42, 100]);
  await flush();
  assert.equal(sampler.capture, null, "learning never starts recording");
  midi.receive([0x90, 42, 100]);
  await flush();
  assert.ok(sampler.capture, "empty learned pad starts actual PCM capture");
  const serial = sampler.serial;
  midi.receive([0x90, 42, 100]);
  await flush();
  assert.equal(
    sampler.serial,
    serial,
    "duplicate held hit does not replace capture",
  );
  for (let i = 0; i < 60; i++) run();
  midi.receive([0x90, 42, 0]);
  run();
  await flush();
  assert.ok(sampler.slots[0]);
  assert.ok(sampler.slots[0].left.some((x) => Math.abs(x) > 0.5));
  assert.ok(sampler.slots[0].left.length / 48000 < 1);
  let plays = 0;
  sampler.play = async () => plays++;
  midi.receive([0x90, 42, 100]);
  midi.receive([0x90, 42, 100]);
  await flush();
  assert.equal(plays, 2, "filled pads retrigger instead of recording");
  midi.receive([0x80, 42, 0]);
  sampler.slots[0] = null;
  midi.receive([0x90, 42, 100]);
  await flush();
  run();
  input.state = "disconnected";
  midi.inputs();
  await flush();
  assert.equal(sampler.capture, null);
  assert.equal(worklet.capture, null);
  assert.equal(sampler.slots[0], null);
  // A note released while storage opens must not record later.
  let ready;
  sampler.restored = false;
  sampler.ready = new Promise((resolve) => (ready = resolve));
  const pending = sampler.midiPress(1, "pending");
  sampler.midiRelease("pending", true);
  ready();
  await pending;
  assert.equal(sampler.capture, null);
  assert.equal(worklet.capture, null);
  // Global stop/blur cancels MIDI capture before ordinary pointer cleanup.
  sampler.restored = true;
  await sampler.midiPress(1, "held");
  run();
  sampler.stop();
  assert.equal(sampler.capture, null);
  assert.equal(worklet.capture, null);
  // Release-to-play requires a real key-up, even if repeat checkbox is off.
  input.state = "connected";
  midi.select("ep");
  elements.get("midi-action").value = "scratch:a";
  elements.get("midi-learn").onclick();
  midi.receive([0x90, 43, 100]);
  const hits = [],
    releases = [];
  midi.api.trigger = (...args) => hits.push(args);
  midi.api.release = (...args) => releases.push(args);
  midi.api.holdScratch = () => true;
  midi.receive([0x90, 43, 100]);
  assert.equal(hits[0][2], true);
  midi.receive([0x90, 43, 0]);
  assert.deepEqual(releases[0], ["midi:0:43"]);
  midi.receive([0x90, 43, 100]);
  midi.disable();
  assert.equal(
    releases.at(-1)[1],
    true,
    "disconnect is cancellation, not release-to-play",
  );
  console.log(
    "MIDI performance: note learn → hold → actual PCM → release → replay; duplicate notes, disconnect, pending setup, blur and release-to-play passed",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
