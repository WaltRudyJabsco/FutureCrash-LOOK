const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  element = () => ({
    value: "",
    textContent: "",
    replaceChildren() {},
    append() {},
  });
let devices = [
    { kind: "audiooutput", deviceId: "speakers", label: "Speakers" },
    { kind: "audiooutput", deviceId: "phones", label: "Headphones" },
  ],
  event;
const scope = {
  document: {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, element());
      return fields.get(id);
    },
    createElement: element,
  },
  navigator: {
    mediaDevices: {
      enumerateDevices: async () => devices,
      addEventListener: (name, fn) => {
        event = fn;
      },
    },
  },
  AudioContext: class {},
  HTMLMediaElement: class {},
};
scope.AudioContext.prototype.setSinkId = () => {};
scope.HTMLMediaElement.prototype.setSinkId = () => {};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-outputs.js", "utf8"),
  scope,
);
(async () => {
  const main = [],
    cue = [];
  let stopped = 0,
    synced = 0;
  const ctx = { setSinkId: async (id) => main.push(id) };
  const outputs = new scope.MercuryOutputs({
    ensure: async () => ctx,
    context: () => ctx,
    syncPreview: async () => synced++,
    cue: async (id) => cue.push(id),
    stopPreview: () => stopped++,
  });
  await outputs.select("main", "speakers");
  await outputs.select("cue", "phones");
  assert.deepEqual(main, ["speakers"]);
  assert.deepEqual(cue, ["phones"]);
  assert.equal(synced, 1);
  await outputs.refresh();
  assert.equal(outputs.main, "speakers");
  assert.equal(outputs.cue, "phones");
  devices = [devices[0]];
  await outputs.refresh(true);
  assert.equal(outputs.main, "speakers");
  assert.equal(outputs.cue, "");
  assert.equal(stopped, 1);
  assert.deepEqual(cue, ["phones", ""]);
  devices = [{ kind: "audiooutput", deviceId: "default", label: "Default" }];
  await outputs.refresh(true);
  assert.equal(outputs.main, "");
  assert.deepEqual(main, ["speakers", ""]);
  ctx.setSinkId = async () => {
    throw Error("unplugged");
  };
  await assert.rejects(outputs.select("main", "bad"), /unplugged/);
  assert.equal(outputs.main, "");
  ctx.setSinkId = async (id) => main.push(id);
  await outputs.select("main", "speakers");
  assert.equal(
    outputs.main,
    "speakers",
    "queue recovers after an output failure",
  );
  console.log(
    "Output controls: independent main/cue, device refresh, disconnection fallback, preview stop, error recovery passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
