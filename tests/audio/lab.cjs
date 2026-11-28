const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const scope = {};
vm.createContext(scope);
for (const name of ["moves", "lab"])
  vm.runInContext(
    fs.readFileSync("signal-window/mercury-mix-" + name + ".js", "utf8"),
    scope,
  );
const L = scope.MercuryLab,
  M = scope.MercuryMoves;
for (const m of M.moves) {
  const copy = L.validate(m);
  copy.points[0][1] = 0.7;
  assert.notEqual(m.points[0][1], 0.7, "editing must not mutate factory moves");
}
assert.throws(
  () =>
    L.validate({
      points: [
        [0, 0, 1],
        [0, 1, 1],
      ],
    }),
  /increasing/,
);
assert.throws(
  () =>
    L.validate({
      points: [
        [0, 0, 1],
        [1, NaN, 1],
      ],
    }),
  /between/,
);
assert.throws(() => L.collection(Array(33).fill(M.moves[0])), /32/);
const m = L.validate({
  ...M.moves[0],
  id: "custom-one",
  key: "a",
  seconds: 2,
  restore: false,
});
M.custom = [m];
assert.equal(M.byKey("a"), m);
assert.equal(M.byId("custom-one"), m);
assert.equal(M.plan(m, 0.25, 120, 1).seconds, 2);
const score = L.captured([
  [0, 4, 1],
  [0.5, 4.2, 0],
  [1, 4, 1],
]);
assert.equal(score.cue, 4);
assert.ok(Math.abs(score.span - 0.2) < 1e-8);
assert.equal(score.points[1][1], 1);
assert.equal(score.points[1][2], 0);
assert.throws(
  () =>
    L.captured([
      [0, 0, 1],
      [0.5, 4, 1],
      [1, 0, 1],
    ]),
  /two-second/,
);
assert.throws(
  () =>
    L.captured([
      [0, 0, 1],
      [0.5, 0, 1],
      [1, 0, 1],
    ]),
  /No record movement/,
);
// Saving reads the visible editor values, not a stale pre-edit snapshot.
const instance = Object.create(L.ScratchLab.prototype);
instance.draft = m;
const fields = {
  "lab-name": { value: "Edited" },
  "lab-key": { value: "a" },
  "lab-beats": { value: "1" },
  "lab-timing": { value: "free" },
  "lab-seconds": { value: "2" },
  "lab-restore": { checked: true },
  "lab-points": {
    querySelectorAll: () =>
      [
        [0, 0, 1],
        [0.5, 0.35, 0],
        [1, 0, 1],
      ].map((p) => ({
        querySelectorAll: () => p.map((v) => ({ value: String(v) })),
      })),
  },
};
instance.$ = (id) => fields[id];
assert.equal(instance.read().points[1][1], 0.35);
console.log(
  "Scratch Lab: validated clone/edit, limits, key assignment, free timing, recorded gestures and visible edit serialization passed",
);
