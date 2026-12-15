const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const scope = { assetURL: (name) => "https://local.test/mix/assets/" + name };
vm.createContext(scope);
const src = fs.readFileSync("signal-window/mercury-mix.js", "utf8");
vm.runInContext(
  src.slice(
    src.indexOf("const SCRATCH_STARTERS"),
    src.indexOf("const records ="),
  ),
  scope,
);
vm.runInContext(
  fs.readFileSync("signal-window/mercury-mix-session.js", "utf8"),
  scope,
);
for (let index = 0; index < 2; index++) {
  const track = scope.starterTrack(index),
    marks = scope.MercurySession.marks(scope.starterMarks(index), 12);
  assert.equal(scope.MercurySession.recordKey(track), "starter:" + index);
  assert.equal(marks.cues.length, 4);
  assert.ok(marks.cues.every((cue, i) => cue === 0.05 + i * 3));
  assert.ok(marks.scratchSpans.every((span, i) => marks.cues[i] + span < 12));
  assert.ok(
    marks.scratchSettings.every(
      (v) => v.release === "finish" && v.pace >= 0.5 && v.pace <= 1.5,
    ),
  );
  assert.ok(
    fs.existsSync("signal-window/" + track.audio_url.split("/").at(-1)),
  );
  const edited = scope.MercurySession.marks({ ...marks, scratchSlot: 2 });
  edited.scratchSettings[2].pace = 1.4;
  assert.equal(
    scope.starterMarks(index).scratchSettings[2].pace,
    1,
    "editing a project leaves prepared defaults intact",
  );
}
assert.throws(() => scope.starterTrack(2), /Unknown/);
console.log(
  "Scratch starters: two local records, eight bounded cues, independent performance settings, stable record identity and editable defaults passed",
);
