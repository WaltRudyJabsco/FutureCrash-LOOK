const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const s = {};
vm.createContext(s);
for (const name of ["moves", "dsp"])
  vm.runInContext(
    fs.readFileSync("signal-window/mercury-mix-" + name + ".js", "utf8"),
    s,
  );
const M = s.MercuryMoves,
  D = s.MercuryDSP;
for (const move of M.moves) {
  const before = JSON.stringify(move),
    base = M.plan(move, 0.25, 120, 1, 0, 1),
    a = M.plan(move, 0.25, 120, 1, 0.05, 71),
    b = M.plan(move, 0.25, 120, 1, 0.05, 71),
    c = M.plan(move, 0.25, 120, 1, 0.05, 72);
  assert.equal(base.variants, undefined);
  assert.equal(a.variants.length, 8);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.notEqual(JSON.stringify(a), JSON.stringify(c));
  assert.equal(JSON.stringify(move), before);
  for (const ps of a.variants) {
    assert.equal(ps[0][0], 0);
    assert.equal(ps.at(-1)[0], 1);
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i],
        q = move.points[i];
      assert.ok(p.every(Number.isFinite));
      assert.ok(p[1] >= 0 && p[1] <= 1);
      assert.ok(p[2] >= 0 && p[2] <= 1);
      assert.ok(Math.abs(p[1] - q[1]) <= q[1] * 0.05 + 1e-10);
      if (q[2] === 0) assert.equal(p[2], 0);
      if (i) {
        const dt = p[0] - ps[i - 1][0],
          original = q[0] - move.points[i - 1][0];
        assert.ok(dt > 0 && Math.abs(dt / original - 1) <= 0.05 + 1e-10);
        if (q[1] === move.points[i - 1][1])
          assert.equal(p[1], ps[i - 1][1], "holds stay stationary");
      }
    }
    assert.ok((M.peakRate(ps) * a.span) / a.seconds <= 1.25 + 1e-9);
  }
}
let Deck;
const scope = {
  sampleRate: 48000,
  Float32Array,
  Math,
  AudioWorkletProcessor: class {
    constructor() {
      this.port = { postMessage() {} };
    }
  },
  registerProcessor(_, C) {
    Deck = C;
  },
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-worklet.js", "utf8"),
  scope,
);
const deck = new Deck(),
  pcm = Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i * 0.03));
deck.port.onmessage({
  data: { type: "load", left: pcm, right: pcm, rate: 48000 },
});
const plan = M.plan(M.moves[0], 0.25, 120, 1, 0.05, 71);
deck.startGesture({ ...plan, seconds: 0.1, cue: 0, token: 1 });
const first = deck.gesture.points;
for (let i = 0; i < 39; i++)
  deck.process([], [[new Float32Array(128), new Float32Array(128)]]);
assert.notEqual(
  deck.gesture.points,
  first,
  "held repetition picks another prepared curve",
);
assert.ok(plan.variants.includes(deck.gesture.points));
assert.doesNotThrow(() =>
  deck.startGesture({ ...plan, cue: 0, variants: [[null, null]] }),
);
assert.equal(deck.gesture.token, 1);
const window = D.soundWindow(9.9, 0.25, 10);
assert.equal(window.start, 9.9);
assert.equal(window.end, 10);
assert.equal(D.soundWindow(-2, 0.25, 10).start, 0);
console.log(
  "Human feel: bounded seeded variation, preserved cuts/holds, exact mode, speed budget, repeat cycling, invalid payloads and mark-window bounds passed",
);
// HTML option values may be '.25', while saved JSON numbers stringify '0.25'.
{
  const source = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
  const select = {
    options: [{ value: ".125" }, { value: ".25" }, { value: ".5" }],
    value: ".5",
  };
  const scope = { $: () => select };
  vm.createContext(scope);
  vm.runInContext(
    source.slice(
      source.indexOf("function restoreSoundLength("),
      source.indexOf("function renderScratchMarks("),
    ),
    scope,
  );
  scope.restoreSoundLength({ scratchSlot: 0, scratchSpans: [0.25] });
  assert.equal(
    select.value,
    ".25",
    "restoring a mark must select a real option rather than blank the length",
  );
}
