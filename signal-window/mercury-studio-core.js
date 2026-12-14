/* Portable project data and audio conversion; no DOM, devices, or network. */
(function (root) {
  "use strict";
  const TRACKS = 4,
    STEPS = 16,
    BANKS = 4,
    MAX_SECONDS = 120,
    MAX_FRAMES = 5760000,
    MAX_BYTES = 256 * 1024 * 1024;
  const INPUTS = ["drums", "deck-a", "deck-b", "pads", "mix", "mic", "effects"];
  const clamp = (v, a, b) =>
    Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
  function settings(raw = {}) {
    return {
      bpm: clamp(raw.bpm ?? 120, 40, 240),
      swing: clamp(raw.swing ?? 0, 0, 0.45),
      bank: Math.round(clamp(raw.bank ?? 0, 0, 3)),
      linked: raw.linked !== false,
      patterns: Array.from({ length: BANKS }, (_, b) =>
        Array.from({ length: TRACKS }, (_, r) =>
          Array.from({ length: STEPS }, (_, s) =>
            clamp(Number(raw.patterns?.[b]?.[r]?.[s] || 0), 0, 1),
          ),
        ),
      ),
      voices: Array.from({ length: TRACKS }, (_, i) => ({
        level: clamp(raw.voices?.[i]?.level ?? 0.7, 0, 1),
      })),
    };
  }
  function track(raw = {}, i = 0) {
    return {
      name: String(raw.name || "Track " + (i + 1)).slice(0, 80),
      input: INPUTS.includes(raw.input) ? raw.input : "drums",
      armed: !!raw.armed,
      level: clamp(raw.level ?? 0.8, 0, 1.5),
      pan: clamp(raw.pan ?? 0, -1, 1),
      send: clamp(raw.send ?? 0, 0, 1),
      mute: !!raw.mute,
      solo: !!raw.solo,
    };
  }
  function clip(value, max = MAX_FRAMES) {
    if (value == null) return null;
    if (
      !(value.left instanceof Float32Array) ||
      !(value.right instanceof Float32Array) ||
      value.left.length !== value.right.length ||
      value.left.length > max
    )
      throw Error("Invalid or oversized audio track.");
    if (
      !value.left.every(Number.isFinite) ||
      !value.right.every(Number.isFinite)
    )
      throw Error("Project audio contains invalid samples.");
    return value.left.length ? { left: value.left, right: value.right } : null;
  }
  function pack(project) {
    const rate = project.rate;
    if (!Number.isInteger(rate) || rate < 8000 || rate > 192000)
      throw Error("Unsupported project sample rate.");
    const limit = Math.min(MAX_FRAMES, Math.floor(rate * MAX_SECONDS));
    const clips = Array.from({ length: 8 }, (_, i) =>
      clip(
        (i < 4 ? project.audio : project.samples)?.[i % 4],
        i < 4 ? limit : rate * 8,
      ),
    );
    const meta = {
      version: 1,
      rate,
      title: String(project.title || "Mercury session").slice(0, 120),
      tracks: Array.from({ length: 4 }, (_, i) =>
        track(project.tracks?.[i], i),
      ),
      drums: settings(project.drums),
      lengths: clips.map((c) => c?.left.length || 0),
    };
    const json = new TextEncoder().encode(JSON.stringify(meta)),
      header = (12 + json.length + 3) & ~3;
    const size =
      header + clips.reduce((sum, c) => sum + (c?.left.length || 0) * 8, 0);
    if (size > MAX_BYTES)
      throw Error("Project exceeds the portable file size limit.");
    const out = new ArrayBuffer(size),
      bytes = new Uint8Array(out);
    bytes.set(new TextEncoder().encode("MSTUDIO1"));
    new DataView(out).setUint32(8, json.length, true);
    bytes.set(json, 12);
    let at = header;
    for (const c of clips)
      if (c)
        for (const channel of [c.left, c.right]) {
          new Float32Array(out, at, channel.length).set(channel);
          at += channel.byteLength;
        }
    return out;
  }
  function unpack(data) {
    if (
      !(data instanceof ArrayBuffer) ||
      data.byteLength < 12 ||
      data.byteLength > MAX_BYTES
    )
      throw Error("Choose a valid Mercury Studio project.");
    const bytes = new Uint8Array(data);
    if (new TextDecoder().decode(bytes.subarray(0, 8)) !== "MSTUDIO1")
      throw Error("This is not a Mercury Studio project.");
    const count = new DataView(data).getUint32(8, true);
    if (count > 131072 || count + 12 > data.byteLength)
      throw Error("Invalid project header.");
    const meta = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(12, 12 + count),
      ),
    );
    if (
      meta.version !== 1 ||
      !Number.isInteger(meta.rate) ||
      meta.rate < 8000 ||
      meta.rate > 192000 ||
      !Array.isArray(meta.lengths) ||
      meta.lengths.length !== 8
    )
      throw Error("Unsupported project format.");
    const limit = Math.min(MAX_FRAMES, meta.rate * MAX_SECONDS);
    let at = (12 + count + 3) & ~3;
    const clips = [];
    for (let i = 0; i < 8; i++) {
      const n = meta.lengths[i];
      if (
        !Number.isInteger(n) ||
        n < 0 ||
        n > (i < 4 ? limit : meta.rate * 8) ||
        at + n * 8 > data.byteLength
      )
        throw Error("Invalid project audio length.");
      clips.push(
        n
          ? clip(
              {
                left: new Float32Array(data, at, n).slice(),
                right: new Float32Array(data, at + n * 4, n).slice(),
              },
              i < 4 ? limit : meta.rate * 8,
            )
          : null,
      );
      at += n * 8;
    }
    if (at !== data.byteLength)
      throw Error("Unexpected trailing project data.");
    return {
      title: String(meta.title || "Mercury session").slice(0, 120),
      rate: meta.rate,
      tracks: Array.from({ length: 4 }, (_, i) => track(meta.tracks?.[i], i)),
      drums: settings(meta.drums),
      audio: clips.slice(0, 4),
      samples: clips.slice(4),
    };
  }
  function resample(c, from, to, max = MAX_FRAMES) {
    if (!c || from === to) return c;
    const n = Math.round((c.left.length * to) / from);
    if (n > max)
      throw Error("Project is too long at this device’s audio rate.");
    const result = {};
    for (const key of ["left", "right"]) {
      const a = c[key],
        b = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i * from) / to,
          j = Math.min(a.length - 1, Math.floor(x));
        b[i] = a[j] + (a[Math.min(j + 1, a.length - 1)] - a[j]) * (x - j);
      }
      result[key] = b;
    }
    return result;
  }
  function wav(c, rate) {
    const n = c.left.length,
      out = new ArrayBuffer(44 + n * 4),
      v = new DataView(out),
      word = (at, s) => {
        for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
      };
    word(0, "RIFF");
    v.setUint32(4, 36 + n * 4, true);
    word(8, "WAVEfmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 2, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 4, true);
    v.setUint16(32, 4, true);
    v.setUint16(34, 16, true);
    word(36, "data");
    v.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 2; k++)
        v.setInt16(
          44 + i * 4 + k * 2,
          Math.round(clamp((k ? c.right : c.left)[i], -1, 1) * 32767),
          true,
        );
    return out;
  }
  root.MercuryStudioCore = {
    TRACKS,
    STEPS,
    BANKS,
    MAX_SECONDS,
    MAX_FRAMES,
    MAX_BYTES,
    INPUTS,
    clamp,
    settings,
    track,
    clip,
    pack,
    unpack,
    resample,
    wav,
  };
})(globalThis);
