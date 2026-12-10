const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const scope = {
  TextEncoder,
  TextDecoder,
  ArrayBuffer,
  DataView,
  Uint8Array,
  Float32Array,
  Math,
};
vm.createContext(scope);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-studio-core.js", "utf8"),
  scope,
);
const C = scope.MercuryStudioCore;
const clip = (n, v) => ({
  left: Float32Array.from({ length: n }, () => v),
  right: Float32Array.from({ length: n }, () => -v),
});
const project = {
  rate: 8000,
  title: "A <real> project",
  tracks: [
    C.track(
      { name: "First", input: "drums", level: 0.4, pan: -0.2, send: 0.3 },
      0,
    ),
  ],
  drums: C.settings({ bpm: 108, swing: 0.2 }),
  audio: [clip(512, 0.5), clip(300, 0.3), null, null],
  samples: [clip(120, 0.2), null, null, null],
};
project.drums.patterns[2][1][4] = 1;
const restored = C.unpack(C.pack(project));
assert.equal(restored.title, project.title);
assert.equal(restored.tracks[0].level, 0.4);
assert.equal(restored.drums.patterns[2][1][4], 1);
assert.deepEqual(restored.audio[0].left, project.audio[0].left);
assert.deepEqual(restored.samples[0].right, project.samples[0].right);
assert.throws(() => C.unpack(new ArrayBuffer(20)));
assert.throws(() => C.unpack(C.pack(project).slice(0, -4)));
assert.throws(() =>
  C.pack({
    ...project,
    audio: [{ left: new Float32Array([NaN]), right: new Float32Array([0]) }],
  }),
);
const converted = C.resample(clip(8000, 0.25), 8000, 48000);
assert.equal(converted.left.length, 48000);
assert.ok(converted.left.every((x) => x === 0.25));
const wav = C.wav(project.audio[0], 8000),
  view = new DataView(wav);
assert.equal(new TextDecoder().decode(new Uint8Array(wav, 0, 4)), "RIFF");
assert.equal(view.getUint32(24, true), 8000);
assert.equal(view.getUint32(40, true), 512 * 4);
let Tape;
const events = [];
const engine = {
  sampleRate: 8000,
  currentFrame: 0,
  Float32Array,
  Math,
  AudioWorkletProcessor: class {
    constructor() {
      this.port = { postMessage: (m) => events.push(m) };
    }
  },
  registerProcessor: (_, value) => (Tape = value),
};
vm.createContext(engine);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-studio-worklet.js", "utf8"),
  engine,
);
// Punching into a running tape must keep backing audio moving until the punch.
const rolling = new Tape();
rolling.port.onmessage({
  data: { type: "load", index: 1, clip: clip(512, 0.4) },
});
rolling.port.onmessage({ data: { type: "play", at: 0 } });
rolling.port.onmessage({
  data: { type: "record", armed: [true, false, false, false], at: 128 },
});
const rollingOut = Array.from({ length: 4 }, () => [
  new Float32Array(128),
  new Float32Array(128),
]);
rolling.process([], rollingOut);
assert.equal(
  rolling.pos,
  128,
  "punch scheduling preserves the running playhead",
);
assert.ok(rollingOut[1][0].every((x) => Math.abs(x - 0.4) < 1e-6));
assert.equal(rolling.written, 0, "input is captured only after the punch time");
const tape = new Tape(),
  send = (m) => tape.port.onmessage({ data: m });
const block = (a = 0.75, b = -0.25) => {
  const out = Array.from({ length: 4 }, () => [
    new Float32Array(128),
    new Float32Array(128),
  ]);
  tape.process(
    [[new Float32Array(128).fill(a), new Float32Array(128).fill(b)]],
    out,
  );
  engine.currentFrame += 128;
  return out;
};
send({ type: "load", index: 0, clip: clip(512, 0.1) });
send({ type: "load", index: 1, clip: clip(512, 0.4) });
send({ type: "seek", frame: 128 });
send({ type: "record", armed: [true, false, false, false], at: 256 });
block();
block();
assert.equal(tape.pos, 128, "wait for synchronized audio-clock start");
const out = block();
assert.equal(out[0][0][0], 0, "armed input is not fed back to its own output");
assert.ok(out[1][0][0] > 0.39, "other tracks remain audible while recording");
send({ type: "stop" });
const take = events.at(-1).tracks;
assert.equal(take[0].left.length, 512);
assert.ok(Math.abs(take[0].left[127] - 0.1) < 1e-6);
assert.equal(take[0].left[128], 0.75);
assert.equal(take[0].left[255], 0.75);
assert.ok(
  Math.abs(take[0].left[256] - 0.1) < 1e-6,
  "overwrite preserves audio after the take",
);
assert.deepEqual(take[1].left, clip(512, 0.4).left, "unarmed track unchanged");
const before = clip(512, 0.1);
send({ type: "load", index: 0, clip: before });
send({ type: "seek", frame: 0 });
send({ type: "play", at: 0 });
assert.ok(
  Math.abs(block()[0][0][0] - 0.1) < 1e-6,
  "undo data loads into actual playback",
);
send({ type: "stop" });
send({ type: "loop", start: 128, end: 256 });
send({ type: "seek", frame: 128 });
send({ type: "record", armed: [true, false, false, false], at: 0 });
block(0.2, 0.2);
block(0.6, 0.6);
send({ type: "stop" });
assert.ok(
  Math.abs(events.at(-1).tracks[0].left[128] - 0.6) < 1e-6,
  "loop records replace the selected section on the next pass",
);
send({ type: "loop", start: null });
send({ type: "record", armed: [true, false, false, false], at: 0 });
tape.written = 8000 * 120 - 64;
block();
assert.equal(tape.recording, false, "bounded take stops automatically");
assert.ok(events.some((e) => e.type === "ended" && e.recorded));
send({ type: "seek", frame: 0 });
send({ type: "play", at: 0 });
block();
assert.equal(tape.playing, true, "take limit does not prevent later playback");
// Full reopen after multiple lanes and a loop overwrite retains actual PCM.
const reopened = C.unpack(
  C.pack({
    ...project,
    audio: events.filter((e) => e.type === "snapshot").at(-1).tracks,
  }),
);
assert.ok(reopened.audio[0].left.some((x) => x > 0.5));
// Exercise the actual drum scheduler with a fake audio clock (not wall-clock timing).
const fields = new Map();
const dom = {
  getElementById(id) {
    if (!fields.has(id)) fields.set(id, { value: 0, checked: false });
    return fields.get(id);
  },
};
const ui = {
  MercuryStudioCore: C,
  document: dom,
  setTimeout() {},
  clearTimeout() {},
  setInterval() {},
  clearInterval() {},
  Math,
};
vm.createContext(ui);
vm.runInContext(fs.readFileSync("signal-window/mercury-studio.js", "utf8"), ui);
const hits = [];
const studio = Object.assign(Object.create(ui.MercuryStudio.prototype), {
  ctx: { currentTime: 0.9 },
  drums: C.settings({ bpm: 120, swing: 0.2 }),
  nextStep: 0,
  nextTime: 1,
  drumEpoch: 1,
  stepButtons: [],
  hit: (...args) => hits.push(args),
});
studio.drums.patterns[0][0][0] = 1;
studio.drums.patterns[0][1][1] = 1;
studio.schedule();
assert.equal(hits[0][1], 1);
assert.ok(Math.abs(studio.nextTime - 1.15) < 1e-9);
studio.ctx.currentTime = 1.07;
studio.schedule();
assert.ok(Math.abs(hits[1][1] - 1.15) < 1e-9);
assert.ok(
  Math.abs(studio.nextTime - 1.25) < 1e-9,
  "swing preserves the beat duration",
);
// Undo keeps both versions, allowing a second undo to redo the take.
(async () => {
  const original = [clip(10, 0.1), null, null, null],
    newer = [clip(10, 0.9), null, null, null];
  Object.assign(studio, {
    recording: false,
    busy: false,
    audio: newer,
    undoAudio: original,
    stop: async () => {},
    loadTrack() {},
    renderTrack() {},
    cacheSoon() {},
    message() {},
  });
  await studio.undo();
  assert.equal(studio.audio, original);
  await studio.undo();
  assert.equal(studio.audio, newer);
  console.log(
    "Studio: portable PCM projects, strict validation, resampling, WAV, synchronized recording, overwrite/undo/reopen, backing playback, loop overwrite, duration limits and swing scheduling passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
