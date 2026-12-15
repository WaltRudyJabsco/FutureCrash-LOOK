const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  storage = new Map(),
  calls = [];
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
const api = {
  actions: [
    { id: "scratch:a", name: "Baby" },
    { id: "sample:15", name: "Pad 16" },
  ],
  panic() {},
  trigger: (...args) => calls.push(args),
  release: (...args) => calls.push(["release", ...args]),
};
const midi = new scope.MercuryMidi.MercuryMidi(api),
  profile = '["Maker","Pads"]';
midi.profile = profile;
midi.bindings = [{ type: "note", channel: 0, number: 42, action: "scratch:a" }];
midi.persist();
fields.get("midi-bank-name").value = "Scratches";
fields.get("midi-bank-rename").onclick();
const original = midi.activeBank;
fields.get("midi-hold").checked = true;
midi.receive([144, 42, 90]);
assert.equal(calls.at(-1)[0], "scratch:a");
fields.get("midi-bank-name").value = "Drums";
midi.addBank(false);
assert.equal(calls.at(-1)[0], "release");
assert.equal(midi.bindings.length, 0);
assert.equal(midi.held.size, 0);
const drums = midi.activeBank;
midi.bindings = [{ type: "note", channel: 0, number: 42, action: "sample:15" }];
midi.persist();
midi.receive([144, 42, 100]);
assert.equal(calls.at(-1)[0], "sample:15");
midi.switchBank(original);
assert.equal(midi.bindings[0].action, "scratch:a");
midi.receive([144, 42, 100]);
assert.equal(calls.at(-1)[0], "scratch:a");
midi.switchBank(drums);
const exported = JSON.parse(JSON.stringify(midi.snapshot()));
const reopened = new scope.MercuryMidi.MercuryMidi(api);
assert.equal(reopened.activeBank, drums);
assert.equal(reopened.banks.length, 2);
assert.equal(reopened.banks[0].name, "Scratches");
assert.equal(reopened.access, null);
reopened.profile = profile;
reopened.applySetup(exported);
assert.equal(reopened.bindings[0].action, "sample:15");
const bad = JSON.parse(JSON.stringify(exported));
bad.banks[1].id = bad.banks[0].id;
assert.throws(() => reopened.applySetup(bad), /Invalid MIDI bank/);
assert.equal(
  reopened.bindings[0].action,
  "sample:15",
  "failed import preserves active setup",
);
const legacy = {
  format: "mercury-midi-setup",
  version: 1,
  profiles: exported.profiles,
};
reopened.applySetup(legacy);
assert.equal(reopened.banks.length, 1);
assert.equal(reopened.activeBank, "default");
console.log(
  "Named MIDI banks: same pad different actions, note release on switch, isolated edits, named persistence, setup round trip, no auto permission, legacy import and malformed rejection passed",
);
