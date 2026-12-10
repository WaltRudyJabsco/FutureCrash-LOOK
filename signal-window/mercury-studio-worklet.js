/* Four synchronous PCM tape lanes. Input monitoring is deliberately off. */
const MAX_TAPE_FRAMES = Math.min(5760000, Math.floor(sampleRate * 120));
class MercuryTape extends AudioWorkletProcessor {
  constructor() {
    super();
    this.tracks = Array.from({ length: 4 }, () => null);
    this.lengths = [0, 0, 0, 0];
    this.armed = [false, false, false, false];
    this.pos = 0;
    this.playing = false;
    this.recording = false;
    this.startAt = 0;
    this.preRolling = false;
    this.written = 0;
    this.loop = null;
    this.meter = 0;
    this.port.onmessage = ({ data: m }) => {
      if (
        m.type === "load" &&
        Number.isInteger(m.index) &&
        m.index >= 0 &&
        m.index < 4 &&
        !this.recording
      ) {
        const c = m.clip;
        if (c === null) {
          this.tracks[m.index] = null;
          this.lengths[m.index] = 0;
        } else if (
          c?.left instanceof Float32Array &&
          c.right instanceof Float32Array &&
          c.left.length === c.right.length &&
          c.left.length <= MAX_TAPE_FRAMES
        ) {
          this.tracks[m.index] = c;
          this.lengths[m.index] = c.left.length;
        }
      }
      if (m.type === "seek" && !this.recording && Number.isFinite(m.frame))
        this.pos = Math.max(
          0,
          Math.min(MAX_TAPE_FRAMES - 1, Math.floor(m.frame)),
        );
      if (m.type === "loop") {
        this.loop =
          Number.isFinite(m.start) &&
          Number.isFinite(m.end) &&
          m.start >= 0 &&
          m.end <= MAX_TAPE_FRAMES &&
          m.end > m.start
            ? { start: Math.floor(m.start), end: Math.floor(m.end) }
            : null;
      }
      if (m.type === "play") {
        this.preRolling = this.playing;
        this.startAt = Number.isFinite(m.at) ? m.at : 0;
        this.playing = true;
      }
      if (
        m.type === "record" &&
        !this.recording &&
        Array.isArray(m.armed) &&
        m.armed.length === 4 &&
        m.armed.some(Boolean)
      ) {
        this.preRolling = this.playing;
        this.armed = m.armed.map(Boolean);
        for (let i = 0; i < 4; i++)
          if (this.armed[i]) {
            const old = this.tracks[i],
              left = new Float32Array(MAX_TAPE_FRAMES),
              right = new Float32Array(MAX_TAPE_FRAMES);
            if (old) {
              left.set(old.left);
              right.set(old.right);
            }
            this.tracks[i] = { left, right };
          }
        this.recording = true;
        this.playing = true;
        this.written = 0;
        this.startAt = Number.isFinite(m.at) ? m.at : 0;
      }
      if (m.type === "stop") {
        this.playing = false;
        this.recording = false;
        this.snapshot();
      }
      if (m.type === "snapshot") this.snapshot();
    };
  }
  snapshot() {
    const tracks = this.tracks.map((c, i) =>
      c
        ? {
            left: c.left.slice(0, this.lengths[i]),
            right: c.right.slice(0, this.lengths[i]),
          }
        : null,
    );
    this.port.postMessage(
      { type: "snapshot", tracks, position: this.pos / sampleRate },
      tracks.flatMap((c) => (c ? [c.left.buffer, c.right.buffer] : [])),
    );
  }
  process(inputs, outputs) {
    const frames = outputs[0]?.[0]?.length || 128;
    const end = this.recording
      ? MAX_TAPE_FRAMES
      : this.loop
        ? this.loop.end
        : Math.max(...this.lengths, 1);
    for (let f = 0; f < frames; f++) {
      const waiting = currentFrame + f < this.startAt;
      if (!this.playing || (waiting && !this.preRolling)) continue;
      const capturing = this.recording && !waiting;
      const p = this.pos;
      for (let t = 0; t < 4; t++) {
        const c = this.tracks[t],
          input = inputs[t];
        if (capturing && this.armed[t] && c) {
          c.left[p] = input?.[0]?.[f] || 0;
          c.right[p] = (input?.[1] || input?.[0])?.[f] || 0;
          this.lengths[t] = Math.max(this.lengths[t], p + 1);
        }
        if (c && p < this.lengths[t] && !(capturing && this.armed[t])) {
          if (outputs[t]?.[0]) outputs[t][0][f] = c.left[p];
          if (outputs[t]?.[1]) outputs[t][1][f] = c.right[p];
        }
      }
      this.pos++;
      if (capturing) this.written++;
      if (this.loop && this.pos >= this.loop.end) this.pos = this.loop.start;
      if (
        this.pos >= end ||
        (this.recording && this.written >= MAX_TAPE_FRAMES)
      ) {
        this.pos = Math.min(this.pos, MAX_TAPE_FRAMES - 1);
        const recorded = this.recording;
        this.playing = false;
        this.recording = false;
        this.port.postMessage({ type: "ended", recorded });
      }
    }
    this.meter += frames;
    if (this.meter >= sampleRate / 15) {
      this.meter = 0;
      this.port.postMessage({
        type: "position",
        seconds: this.pos / sampleRate,
        playing: this.playing,
        recording: this.recording,
      });
    }
    return true;
  }
}
registerProcessor("mercury-tape", MercuryTape);
