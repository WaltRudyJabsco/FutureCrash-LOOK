const fs = require("fs"),
  assert = require("assert");
(async () => {
  const source = fs.readFileSync("signal-window/lounge.js", "utf8");
  const { ShuffleQueue, safeMediaURL, contextSummary, boundedRows } =
    await import(
      "data:text/javascript;base64," + Buffer.from(source).toString("base64")
    );
  const q = new ShuffleQueue(() => 0.3),
    rows = [
      { id: "a", title: "One" },
      { id: "b", title: "Two" },
      { id: "c", title: "Three" },
    ];
  q.replace(rows);
  const order = [q.step().id, q.step().id, q.step().id];
  assert.equal(new Set(order).size, 3);
  assert.equal(q.step().id, order[0]);
  assert.equal(q.step(-1).id, order[2]);
  const current = q.current().id;
  q.replace([...rows, { id: "d", title: "Four" }]);
  assert.equal(
    q.current().id,
    current,
    "refresh preserves what is on the wall",
  );
  q.replace([]);
  assert.equal(q.step(), null);
  const base = "https://fabric.test:7331";
  assert.equal(
    safeMediaURL("/api/museum/image?id=one", base),
    base + "/api/museum/image?id=one",
  );
  for (const url of [
    "https://attacker.test/api/museum/image",
    "javascript:alert(1)",
    "/api/chat",
    "/api/media/browser/../secrets",
    "//attacker.test/movie",
  ])
    assert.equal(safeMediaURL(url, base), null);
  assert.equal(boundedRows([{}, null, { id: "1", title: "Art" }]).length, 1);
  assert.match(
    contextSummary(
      { id: "one", title: "Painted field", artist: "Artist" },
      null,
    ),
    /Painted field/,
  );
  assert.ok(contextSummary({ title: "x".repeat(2000) }, null).length <= 1200);
  assert.ok(
    !source.includes("SpeechRecognition"),
    "voice uses the local recording/transcription path",
  );
  console.log(
    "Lounge state: random non-repeating rotation, history, preserved selection, empty library, same-origin media paths and bounded visible context passed",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
