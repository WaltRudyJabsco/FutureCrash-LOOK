const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const scope = {};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-effects.js", "utf8"),
  scope,
);
const nodes = [];
function node() {
  const n = {
    edges: new Set(),
    gain: {
      setTargetAtTime(v) {
        this.value = v;
      },
    },
    delayTime: {
      setTargetAtTime(v) {
        this.value = v;
      },
    },
    frequency: {},
    connect(other) {
      this.edges.add(other);
    },
    disconnect(other) {
      if (other) this.edges.delete(other);
      else this.edges.clear();
    },
  };
  nodes.push(n);
  return n;
}
const ctx = {
  currentTime: 0,
  createGain: node,
  createDelay: node,
  createBiquadFilter: node,
  createConvolver: node,
};
const output = node(),
  source = node(),
  fx = new scope.MercuryEffects.SharedEffects(ctx, output, {});
fx.add("deck-a", source);
const sends = fx.sources.get("deck-a");
const count = nodes.length;
fx.add("deck-a", source);
assert.equal(nodes.length, count);
fx.set({
  time: 0.4,
  feedback: 0.5,
  level: 0.8,
  sends: { "deck-a": { delay: 0.4, reverb: 0.2 } },
});
assert.equal(sends.delay.gain.value, 0.4);
assert.equal(sends.reverb.gain.value, 0.2);
assert.equal(fx.return.gain.value, 0.8);
assert.ok(fx.return.edges.has(output));
assert.ok(!fx.return.edges.has(fx.delay));
assert.ok(!fx.return.edges.has(fx.verb));
assert.ok(
  !fx.return.edges.has(sends.delay),
  "wet return never feeds its own send",
);
fx.set({ enabled: false, sends: { "deck-a": { delay: 1, reverb: 1 } } });
assert.equal(fx.return.gain.value, 0);
assert.equal(fx.feedback.gain.value, 0);
assert.equal(sends.delay.gain.value, 0);
fx.set({
  feedback: 999,
  time: -8,
  level: Infinity,
  sends: { "deck-a": { delay: NaN, reverb: 6 } },
});
assert.equal(fx.state.feedback, 0.6);
assert.equal(fx.state.time, 0.08);
assert.equal(fx.state.level, 0);
assert.equal(sends.reverb.gain.value, 1);
const next = node();
fx.add("deck-a", next);
assert.ok(!source.edges.has(sends.delay));
assert.equal(sends.delay.edges.size, 0);
assert.equal(fx.sources.size, 1);
console.log(
  "Shared effects: independent source sends, wet return isolation, bounded feedback, bypass, source replacement and no duplicate connections passed",
);
