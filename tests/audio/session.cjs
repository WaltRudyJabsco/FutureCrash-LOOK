const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert"),
  { webcrypto } = require("crypto");
const scope = {
  Blob,
  File,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  ArrayBuffer,
  DataView,
  Float32Array,
  crypto: webcrypto,
  Math,
};
vm.createContext(scope);
for (const name of [
  "mercury-mix-session",
  "mercury-mix-effects",
  "mercury-mix-moves",
  "mercury-mix-lab",
  "mercury-mix-midi",
  "mercury-mix-sampler",
  "mercury-studio-core",
])
  vm.runInContext(
    fs.readFileSync("signal-window/" + name + ".js", "utf8"),
    scope,
  );
const S = scope.MercurySession;
const main = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
const start = main.indexOf("async function buildCompleteProject("),
  end = main.indexOf("async function openCompleteProject(", start);
const actions = new Set(["scratch:a", "sample:0", "mark:0", "play", "drum:0"]);
const setup = {
  format: "mercury-midi-setup",
  version: 1,
  profiles: {
    '["Maker","Pads"]': [
      {
        type: "note",
        channel: 1,
        number: 42,
        action: "scratch:a",
        label: "A 1",
      },
    ],
  },
  sensitivity: 0.6,
  hold: true,
};
const midi = Object.assign(
  Object.create(scope.MercuryMidi.MercuryMidi.prototype),
  { actions, snapshot: () => setup },
);
const custom = {
  id: "custom-test",
  name: "Personal chirp",
  key: "g",
  beats: 1,
  points: [
    [0, 0, 1],
    [0.5, 1, 0],
    [1, 0, 1],
  ],
};
const audio = {
  left: new Float32Array(4000).fill(0.4),
  right: new Float32Array(4000).fill(-0.3),
};
const tape = {
  title: "Real tape",
  rate: 8000,
  audio: [audio, null, null, null],
  samples: [audio, null, null, null],
  tracks: [{ name: "Beat", input: "effects", armed: false, level: 0.6 }],
  drums: { bpm: 103, swing: 0.1 },
};
(async () => {
  const file = new File(["a stable original recording"], "record.wav", {
      type: "audio/wav",
    }),
    key = "local:" + (await S.hash(file));
  const same = new File([await file.arrayBuffer()], "renamed.wav");
  assert.equal(
    await S.hash(same),
    await S.hash(file),
    "identity follows content, not file name",
  );
  const defaults = S.marks({
    cues: [0.1, null, 0.8, null],
    scratchSpans: [0.25, null, 0.5, null],
    scratchSettings: [
      { release: "finish", pace: 0.8, feel: 0.02 },
      null,
      null,
      null,
    ],
    note: "original",
  });
  const set = {
    format: "mercury-mix-set",
    version: 1,
    prefs: { feel: 0.03 },
    decks: [
      {
        track: { kind: "local", localKey: key, localName: "record.wav" },
        cues: [0.3, 0.5, null, null],
        scratchSettings: [
          { release: "play", pace: 1.2, feel: 0.04 },
          null,
          null,
          null,
        ],
        recordNote: "project override",
      },
      {},
    ],
  };
  Object.assign(scope, {
    records: {
      ready: Promise.resolve(),
      active: [key],
      metadata: new Map(),
      files: new Map([
        [
          key,
          { localKey: key, localName: "record.wav", title: "Record", file },
        ],
      ]),
      defaults: new Map([[key, defaults]]),
    },
    pads: {
      ready: Promise.resolve(),
      slots: Array.from({ length: 16 }, (_, i) =>
        i === 0 || i === 15 ? audio : null,
      ),
      row: (index) => ({
        index,
        title: "My pad",
        rate: 8000,
        start: 0.1,
        end: 0.4,
        ...audio,
      }),
    },
    studio: { recovery: Promise.resolve(), project: () => tape },
    lab: { saved: [custom] },
    midi,
    pendingLocalDecks: new Map(),
    missingRecords: new Map(),
    recording: null,
    decks: [{ track: set.decks[0].track }, {}],
    captureSet: () => set,
    effectsState: scope.MercuryEffects.settings({
      sends: { "deck-a": { delay: 0.4, reverb: 0.2 } },
    }),
    $: () => ({ value: 0.65 }),
  });
  vm.runInContext(main.slice(start, end), scope);
  const blob = await scope.buildCompleteProject(true),
    parsed = await scope.readCompleteProject(blob);
  assert.equal(parsed.crate.length, 1);
  assert.equal(parsed.crate[0].file.size, file.size);
  assert.equal(parsed.meta.set.decks[0].cues[0], 0.3);
  assert.equal(parsed.meta.defaults[0].marks.cues[0], 0.1);
  assert.equal(parsed.meta.defaults[0].marks.note, "original");
  assert.equal(parsed.meta.defaults[0].marks.scratchSettings[0].pace, 0.8);
  assert.equal(parsed.meta.set.decks[0].scratchSettings[0].pace, 1.2);
  assert.deepEqual(parsed.samples[0].left, audio.left);
  assert.equal(parsed.samples[0].start, 0.1);
  assert.deepEqual(parsed.samples[15].left, audio.left);
  assert.equal(parsed.samples[0].end, 0.4);
  assert.equal(parsed.tape.tracks[0].input, "effects");
  assert.deepEqual(parsed.tape.audio[0].right, audio.right);
  assert.equal(parsed.custom[0].name, "Personal chirp");
  assert.equal(parsed.midiSetup.profiles['["Maker","Pads"]'][0].number, 42);
  assert.equal(parsed.midiSetup.hold, true);
  assert.equal(parsed.meta.effects.sends["deck-a"].delay, 0.4);
  const refs = await scope.readCompleteProject(
    await scope.buildCompleteProject(false),
  );
  assert.equal(
    refs.crate[0].file,
    null,
    "optional source music is omitted, samples/tape remain portable",
  );
  assert.ok(refs.samples[0]);
  assert.ok(refs.tape.audio[0]);
  const broken = new Uint8Array(await blob.arrayBuffer());
  broken[broken.length - 1] ^= 1;
  await assert.rejects(S.unpack(new Blob([broken])), /checksum/);
  await assert.rejects(S.unpack(blob.slice(0, -1)), /truncated/);
  await assert.rejects(S.unpack(new Blob([blob, "extra"])), /end/);
  await assert.rejects(
    S.pack({}, [
      { name: "dup", blob: new Blob([]) },
      { name: "dup", blob: new Blob([]) },
    ]),
    /Invalid/,
  );
  await assert.rejects(
    S.pack({}, [{ name: "../escape", blob: new Blob([]) }]),
    /Invalid/,
  );
  const invalidPad = await S.unpack(blob);
  invalidPad.meta.samples[0].rate = 1;
  await assert.rejects(
    scope.readCompleteProject(
      await S.pack(
        invalidPad.meta,
        [...invalidPad.parts].map(([name, blob]) => ({ name, blob })),
      ),
    ),
    /sample pad/,
  );
  const invalidMoves = await S.unpack(blob);
  invalidMoves.meta.custom[0].points = [
    [0, 0, 1],
    [0, 1, 1],
  ];
  await assert.rejects(
    scope.readCompleteProject(
      await S.pack(
        invalidMoves.meta,
        [...invalidMoves.parts].map(([name, blob]) => ({ name, blob })),
      ),
    ),
    /increasing/,
  );
  assert.throws(
    () =>
      midi.validateSetup({
        ...setup,
        profiles: {
          x: [{ type: "note", channel: 17, number: 42, action: "scratch:a" }],
        },
      }),
    /mapping/,
  );
  assert.throws(
    () =>
      midi.validateSetup({
        ...setup,
        profiles: {
          x: [
            ...setup.profiles['["Maker","Pads"]'],
            ...setup.profiles['["Maker","Pads"]'],
          ],
        },
      }),
    /Duplicate/,
  );
  // Persistence failure must not claim a new global default was saved.
  const store = new S.RecordStore();
  await store.ready;
  store.write = async () => {
    throw Error("full");
  };
  await assert.rejects(store.remember(key, defaults), /full/);
  assert.equal(store.defaults.has(key), false);
  const added = await store.add(file);
  assert.equal(added.localKey, key);
  assert.equal(store.active.length, 1);
  assert.equal(store.storageUnavailable, true);
  await store.add(same);
  assert.equal(
    store.active.length,
    1,
    "reimporting the same recording cannot shuffle its identity",
  );
  store.write = async () => {};
  await store.remember(key, defaults);
  defaults.cues[0] = 9;
  assert.equal(
    store.defaults.get(key).cues[0],
    0.1,
    "stored marks are independent copies",
  );
  const clean = S.marks(
    {
      cues: [Infinity, -1, 999],
      scratchSpans: [NaN, -1, 8],
      scratchSlot: 99,
      note: "x".repeat(700),
    },
    2,
  );
  assert.equal(clean.cues[0], null);
  assert.equal(clean.cues[1], 0);
  assert.equal(clean.cues[2], 1.99);
  assert.equal(clean.scratchSlot, 3);
  assert.equal(clean.note.length, 500);
  // A project's selected crate survives reload without collecting every older project.
  const otherKey = "local:" + "b".repeat(64),
    reloaded = Object.assign(Object.create(S.RecordStore.prototype), {
      files: new Map(),
      defaults: new Map(),
      metadata: new Map(),
      active: [],
      all: async (name) =>
        name === "files"
          ? [
              { localKey: otherKey, file, localName: "old.wav" },
              { localKey: key, file, localName: "record.wav" },
            ]
          : [],
      get: async (storeName, k) =>
        storeName === "recovery"
          ? {
              rows: [
                {
                  localKey: key,
                  localName: "record.wav",
                  title: "Current record",
                },
              ],
            }
          : { localKey: otherKey, file, localName: "old.wav" },
    });
  await reloaded.restore();
  assert.deepEqual(reloaded.active, [key]);
  assert.equal(reloaded.files.has(otherKey), false);
  assert.ok(await reloaded.cached(otherKey));
  assert.deepEqual(
    reloaded.active,
    [key],
    "finding an older cached source does not add it to this project",
  );
  let activeSnapshot;
  reloaded.write = async (name, row) => {
    activeSnapshot = row;
  };
  await reloaded.persistActive();
  assert.equal(activeSnapshot.rows.length, 1);
  assert.equal(activeSnapshot.rows[0].localKey, key);
  assert.equal(
    activeSnapshot.rows[0].file,
    undefined,
    "selection metadata does not duplicate audio blobs",
  );
  console.log(
    "Session: complete sources/pads/custom moves/MIDI/effects/Tape round-trip, reference-only saves, independent record defaults, content identity, storage fallback and malformed/checksum rejection passed",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
