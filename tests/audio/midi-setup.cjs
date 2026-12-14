const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  storage = new Map(),
  hits = [];
const el = () => ({
  value: "",
  checked: false,
  append() {},
  replaceChildren() {},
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
const midi = new scope.MercuryMidi.MercuryMidi({
    actions: [{ id: "scratch:a", name: "Baby" }],
    panic() {},
    release() {},
    trigger: (...a) => hits.push(a),
  }),
  profile = '["Maker","Pads"]';
const setup = {
  format: "mercury-midi-setup",
  version: 1,
  profiles: {
    [profile]: [
      {
        type: "note",
        channel: 2,
        number: 42,
        action: "scratch:a",
        label: "Bank B 1",
      },
    ],
  },
  sensitivity: 0.45,
  hold: true,
};
midi.profile = profile;
midi.applySetup(setup);
assert.equal(midi.access, null, "importing never requests device access");
assert.equal(midi.bindings[0].number, 42);
assert.equal(midi.bindings[0].label, "Bank B 1");
assert.equal(fields.get("midi-hold").checked, true);
const exported = midi.snapshot();
assert.equal(exported.sensitivity, 0.45);
assert.equal(exported.profiles[profile][0].channel, 2);
midi.port = {};
midi.receive([0x91, 99, 80]);
assert.match(
  fields.get("midi-last-message").textContent,
  /Channel 2 · note 99/,
);
assert.equal(hits.length, 0, "unmapped messages are visible without firing");
midi.receive([0x92, 42, 100]);
assert.equal(hits.length, 1);
assert.equal(hits[0][0], "scratch:a");
assert.equal(
  JSON.parse(storage.get("mercury-mix-midi-v1"))[profile][0].number,
  42,
);
console.log(
  "MIDI setup: full profile/label/channel/hold/velocity import-export, no auto-permission, persisted mappings and visible unmapped notes passed",
);
