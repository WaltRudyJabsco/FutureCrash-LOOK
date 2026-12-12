const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  storage = new Map();
const el = () => ({
  value: "",
  append() {},
  addEventListener() {},
  replaceChildren() {},
});
const scope = {
  document: {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, el());
      return fields.get(id);
    },
    createElement: el,
  },
  localStorage: {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
  },
  window: { addEventListener() {} },
};
vm.createContext(scope);
for (const name of ["midi", "moves", "sampler"])
  vm.runInContext(
    fs.readFileSync(`signal-window/mercury-mix-${name}.js`, "utf8"),
    scope,
  );
const { strength, MercuryMidi } = scope.MercuryMidi;
assert.equal(strength(127, 1), 1);
assert.equal(strength(1, 0), 1);
assert.ok(strength(32, 1) < strength(100, 1));
for (const x of [NaN, Infinity, -100, 999])
  assert.ok(Number.isFinite(strength(x, NaN)));
const hits = [];
const midi = new MercuryMidi({
  actions: [{ id: "sample:0", name: "Sample" }],
  trigger: (...args) => hits.push(args),
  release() {},
});
midi.port = {};
midi.bindings = [{ type: "note", channel: 0, number: 36, action: "sample:0" }];
midi.receive([144, 36, 32]);
midi.receive([144, 36, 120]);
assert.ok(hits[0][3] < hits[1][3]);
assert.match(fields.get("midi-last-hit").textContent, /120/);
fields.get("midi-sensitivity").value = "0";
fields.get("midi-sensitivity").oninput();
midi.receive([144, 36, 1]);
assert.equal(hits.at(-1)[3], 1);
const count = hits.length;
midi.receive([144, 36, 0]);
assert.equal(hits.length, count, "velocity zero is note-off");
assert.equal(storage.get("mercury-mix-midi-v1-velocity"), "0");
const restored = new MercuryMidi({ actions: [] });
assert.equal(restored.sensitivity, 0);
const M = scope.MercuryMoves;
for (const move of M.moves) {
  const phrase = M.plan(move, 0.25, 120, 1, 0.04, 71),
    before = JSON.stringify(phrase);
  const soft = M.express(phrase, 0.2),
    hard = M.express(phrase, 1);
  assert.equal(hard, phrase);
  assert.equal(soft.seconds, phrase.seconds);
  assert.equal(soft.seed, phrase.seed);
  assert.ok(soft.span < phrase.span);
  for (let i = 0; i < soft.points.length; i++) {
    assert.equal(soft.points[i][0], phrase.points[i][0]);
    assert.equal(soft.points[i][1], phrase.points[i][1]);
    if (phrase.points[i][2] === 0) assert.equal(soft.points[i][2], 0);
  }
  assert.equal(
    JSON.stringify(phrase),
    before,
    "velocity does not mutate preset or human curves",
  );
  assert.deepEqual(
    Array.from(soft.variants[0], (p) => p[0]),
    Array.from(phrase.variants[0], (p) => p[0]),
  );
  assert.ok(
    (M.peakRate(soft.points) * soft.span) / soft.seconds <=
      (M.peakRate(phrase.points) * phrase.span) / phrase.seconds + 1e-9,
  );
}
// Render the actual worklet: velocity must reach PCM, not just the UI plan.
let Deck;
const workletScope = {
  sampleRate: 48000,
  Float32Array,
  Math,
  AudioWorkletProcessor: class {
    constructor() {
      this.port = { postMessage() {} };
    }
  },
  registerProcessor(_, value) {
    Deck = value;
  },
};
vm.createContext(workletScope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-worklet.js", "utf8"),
  workletScope,
);
function renderHit(intensity) {
  const deck = new Deck(),
    pcm = new Float32Array(48000).fill(0.5);
  deck.port.onmessage({
    data: { type: "load", left: pcm, right: pcm, rate: 48000 },
  });
  deck.startGesture({
    ...M.express(M.plan(M.moves[0], 0.25, 120, 1, 0.04, 71), intensity),
    cue: 0,
    token: 1,
  });
  let energy = 0;
  for (let i = 0; i < 150; i++) {
    const output = [new Float32Array(128), new Float32Array(128)];
    deck.process([], [output]);
    for (const value of output[0]) {
      assert.ok(Number.isFinite(value));
      energy += value * value;
    }
  }
  return energy;
}
assert.ok(
  renderHit(0.2) < renderHit(1) * 0.8,
  "soft scratch is gentler in actual rendered audio",
);
const gains = [],
  starts = [];
const ctx = {
  state: "running",
  currentTime: 0,
  createGain() {
    const g = { gain: {}, connect() {}, disconnect() {} };
    gains.push(g);
    return g;
  },
  createBufferSource() {
    return {
      connect() {},
      disconnect() {},
      start(...a) {
        starts.push(a);
      },
      stop() {},
    };
  },
};
const sampler = Object.assign(Object.create(scope.MercurySampler.prototype), {
  restored: true,
  slots: [{ buffer: { duration: 1 } }],
  context: () => ctx,
  output: () => null,
  paintSoon() {},
});
(async () => {
  await sampler.midiPress(0, "soft", 0.2);
  const soft = gains.at(-1).gain.value;
  await sampler.midiPress(0, "hard", 1);
  assert.equal(gains.at(-1).gain.value, 1);
  assert.equal(soft, 0.2);
  assert.deepEqual(
    starts[0],
    starts[1],
    "sample hit changes loudness, not pitch or trim",
  );
  await sampler.trigger(0);
  assert.equal(gains.at(-1).gain.value, 1, "keyboard keeps full strength");
  scope.MercuryStudioCore = {};
  vm.runInContext(
    fs.readFileSync("signal-window/mercury-studio.js", "utf8"),
    scope,
  );
  const studio = Object.assign(Object.create(scope.MercuryStudio.prototype), {
    ctx,
    drumBuffers: [{}],
    drums: { voices: [{ level: 0.7 }] },
    voices: new Set(),
    drumBus: {},
  });
  studio.hit(0, 0, 0.2);
  assert.ok(Math.abs(gains.at(-1).gain.value - 0.14) < 1e-9);
  studio.hit(0, 0, 1);
  assert.equal(gains.at(-1).gain.value, 0.7);
  console.log(
    "Velocity: actual MIDI strengths, saved sensitivity/off, unchanged cut timing/seed/variation, bounded scratch speed, sample and drum gains passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
