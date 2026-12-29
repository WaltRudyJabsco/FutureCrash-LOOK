const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  storage = new Map(),
  calls = [];
const el = () => ({
  value: "",
  checked: false,
  children: [],
  append(child) {
    this.children.push(child);
  },
  replaceChildren() {
    this.children = [];
  },
  addEventListener() {},
});
const scope = {
  document: {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, el());
      return fields.get(id);
    },
    createElement: el,
  },
  window: { addEventListener() {} },
  localStorage: {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
  },
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-midi.js", "utf8"),
  scope,
);
const api = {
  actions: [
    { id: "scratch:a", name: "Baby" },
    { id: "sample:0", name: "Pad 1" },
  ],
  panic() {},
  release: (...args) => calls.push(["release", ...args]),
  trigger: (...args) => calls.push(args),
};
const midi = new scope.MercuryMidi.MercuryMidi(api),
  profile = '["Maker","Pads"]';
midi.profile = profile;
midi.port = {};
function learn(action, n, channel = 0) {
  fields.get("midi-action").value = action;
  fields.get("midi-learn").onclick();
  midi.receive([144 + channel, n, 100]);
}
learn("scratch:a", 36);
learn("scratch:a", 37);
learn("scratch:a", 36, 1);
assert.equal(midi.bindings.length, 3);
assert.equal(calls.length, 0, "learn consumes each hit");
fields.get("midi-hold").checked = true;
midi.receive([144, 36, 80]);
midi.receive([144, 37, 100]);
midi.receive([128, 36, 0]);
assert.equal(calls.at(-1)[1], "midi:0:36");
assert.ok(midi.held.has("0:37"));
midi.receive([128, 37, 0]);
assert.equal(midi.held.size, 0);
learn("sample:0", 36);
assert.equal(midi.bindings.length, 3);
assert.equal(
  midi.bindings.filter((r) => r.action === "scratch:a").length,
  2,
  "reassignment keeps other action triggers",
);
const snapshot = JSON.parse(JSON.stringify(midi.snapshot()));
midi.applySetup(snapshot);
assert.equal(midi.bindings.length, 3);
const clearAction = fields.get("midi-forget").onclick;
const reloaded = new scope.MercuryMidi.MercuryMidi(api);
assert.equal(
  reloaded.profiles[profile].length,
  3,
  "browser restart retains all triggers",
);
const malformed = JSON.parse(JSON.stringify(snapshot));
malformed.banks[0].profiles[profile].push({
  ...malformed.banks[0].profiles[profile][0],
  action: "scratch:a",
});
assert.throws(() => midi.applySetup(malformed), /Duplicate/);
midi.render();
const rows = fields.get("midi-mappings").children;
rows[1].children[0].onclick();
assert.equal(midi.bindings.length, 2);
assert.ok(midi.bindings.some((r) => r.action === "scratch:a"));
fields.get("midi-action").value = "scratch:a";
clearAction();
assert.equal(midi.bindings.length, 1);
assert.equal(midi.bindings[0].action, "sample:0");
// Two held triggers for one empty pad must finish or cancel when the last releases.
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-sampler.js", "utf8"),
  scope,
);
const messages = [],
  sampler = Object.assign(Object.create(scope.MercurySampler.prototype), {
    midiDown: new Map([
      ["first", 0],
      ["second", 0],
    ]),
    down: new Set([0]),
    capture: {
      index: 0,
      token: 1,
      midiToken: "first",
      deck: {
        nodes: { source: { port: { postMessage: (m) => messages.push(m) } } },
      },
    },
    render() {},
  });
sampler.midiRelease("first");
assert.equal(messages.length, 0);
sampler.midiRelease("second");
assert.equal(messages.at(-1).type, "capture-stop");
sampler.midiDown = new Map([
  ["first", 0],
  ["second", 0],
]);
sampler.midiRelease("first", true);
sampler.midiRelease("second", true);
assert.equal(sampler.capture, null);
assert.equal(messages.at(-1).type, "capture-cancel");
console.log(
  "Multiple MIDI triggers: additive learn, per-note reassignment, channels, independent releases, export/import/restart, individual removal, clear action, ambiguous import rejection and overlapping sample capture passed",
);
