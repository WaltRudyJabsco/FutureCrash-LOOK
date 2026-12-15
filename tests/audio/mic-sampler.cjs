const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const fields = new Map(),
  messages = [],
  stored = [];
let requests = 0,
  stopped = 0,
  connections = [];
const element = () => ({
  dataset: {},
  value: "",
  options: [],
  textContent: "",
  append(o) {
    this.options.push(o);
  },
  replaceChildren() {},
  setAttribute() {},
  classList: { toggle() {} },
  addEventListener() {},
});
const track = {
    stop() {
      stopped++;
    },
  },
  stream = { getTracks: () => [track], getAudioTracks: () => [track] };
let SampleNode;
const context = {
  state: "running",
  sampleRate: 48000,
  destination: {},
  createMediaStreamSource: () => ({
    connect: (n) => connections.push(n),
    disconnect() {},
  }),
  createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
  createBuffer: (channels, length, rate) => {
    const data = [new Float32Array(length), new Float32Array(length)];
    return {
      duration: length / rate,
      copyToChannel: (s, i) => data[i].set(s),
      getChannelData: (i) => data[i],
    };
  },
  decodeAudioData: async () => ({
    length: 48000,
    sampleRate: 48000,
    duration: 1,
    numberOfChannels: 1,
    getChannelData: () => Float32Array.from({ length: 48000 }, () => 0.25),
  }),
};
const scope = {
  document: {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, element());
      return fields.get(id);
    },
    createElement: element,
  },
  window: { addEventListener() {} },
  navigator: {
    mediaDevices: {
      getUserMedia: async () => {
        requests++;
        return stream;
      },
      enumerateDevices: async () => [],
    },
  },
  AudioWorkletNode: class {
    constructor(ctx, name, options) {
      assert.equal(options.processorOptions.captureInput, true);
      this.port = { postMessage: (m) => messages.push(m), close() {} };
      SampleNode = this;
    }
    connect(n) {
      assert.equal(n.gain.value, 0, "no live mic monitoring");
    }
    disconnect() {}
  },
  Float32Array,
  requestAnimationFrame() {},
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-sampler.js", "utf8"),
  scope,
);
const S = scope.MercurySampler;
S.prototype.restore = async () => {};
const sampler = new S({
  ensure: async () => context,
  context: () => context,
  selected: () => 0,
  decks: [],
  output: () => ({}),
  status() {},
});
sampler.store = async (i, row) => stored.push({ i, row });
(async () => {
  await sampler.ready;
  assert.equal(requests, 0);
  assert.equal(sampler.buttons.length, 16);
  await sampler.connectMic();
  assert.equal(requests, 1);
  assert.equal(fields.get("sample-source").value, "mic");
  await sampler.press(15);
  assert.equal(messages.at(-1).type, "capture-start");
  sampler.release(15);
  assert.equal(messages.at(-1).type, "capture-stop");
  await sampler.receive(sampler.micDeck, {
    type: "capture-complete",
    token: sampler.capture.token,
    frames: 4800,
    peak: 0.5,
    rate: 48000,
    left: new Float32Array(4800).fill(0.5),
    right: new Float32Array(4800).fill(0.5),
  });
  assert.equal(sampler.slots[15].title, "Microphone");
  assert.equal(stored.at(-1).row.left.length, 4800);
  await sampler.press(14);
  sampler.disconnectMic();
  assert.equal(sampler.capture, null);
  assert.equal(stopped, 1);
  assert.equal(sampler.micDeck, null);
  await sampler.loadFile(13, {
    name: "snare.wav",
    size: 10,
    arrayBuffer: async () => new ArrayBuffer(1),
  });
  assert.equal(sampler.slots[13].title, "snare.wav");
  assert.equal(sampler.row(13).right[0], 0.25);
  await assert.rejects(sampler.loadFile(13, { size: 10 }), /Erase/);
  assert.equal(sampler.slots[15].title, "Microphone");
  scope.navigator.mediaDevices.getUserMedia = async () => {
    throw Error("permission denied");
  };
  await assert.rejects(sampler.connectMic(), /permission denied/);
  assert.equal(sampler.micDeck, null);
  console.log(
    "16-pad sampler: opt-in microphone, muted monitoring, press/release PCM, disconnect cancellation, pad16 storage, mono file import, occupied-pad protection and permission failure passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
