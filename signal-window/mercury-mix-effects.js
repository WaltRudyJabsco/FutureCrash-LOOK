/* Two shared sends. Return audio never feeds its own send graph. */
(function (root) {
  "use strict";
  const IDS = [
    "deck-a",
    "deck-b",
    "pads",
    "drums",
    "tape-0",
    "tape-1",
    "tape-2",
    "tape-3",
  ];
  const clamp = (v, a, b) =>
    Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
  function settings(raw = {}) {
    return {
      enabled: raw.enabled !== false,
      time: clamp(raw.time ?? 0.25, 0.08, 1),
      feedback: clamp(raw.feedback ?? 0.3, 0, 0.6),
      level: clamp(raw.level ?? 0.7, 0, 1),
      sends: Object.fromEntries(
        IDS.map((id) => [
          id,
          {
            delay: clamp(raw.sends?.[id]?.delay ?? 0, 0, 1),
            reverb: clamp(raw.sends?.[id]?.reverb ?? 0, 0, 1),
          },
        ]),
      ),
    };
  }
  class SharedEffects {
    constructor(ctx, output, impulse) {
      this.ctx = ctx;
      this.sources = new Map();
      this.state = settings();
      this.return = ctx.createGain();
      this.delay = ctx.createDelay(1);
      this.feedback = ctx.createGain();
      this.filter = ctx.createBiquadFilter();
      this.verb = ctx.createConvolver();
      this.verb.buffer = impulse;
      this.filter.type = "lowpass";
      this.filter.frequency.value = 2600;
      this.delay.connect(this.filter);
      this.filter.connect(this.feedback);
      this.feedback.connect(this.delay);
      this.filter.connect(this.return);
      this.verb.connect(this.return);
      this.return.connect(output);
      this.set(this.state);
    }
    add(id, source) {
      if (
        !IDS.includes(id) ||
        !source ||
        this.sources.get(id)?.source === source
      )
        return;
      const old = this.sources.get(id);
      if (old) {
        old.source.disconnect(old.delay);
        old.source.disconnect(old.reverb);
        old.delay.disconnect();
        old.reverb.disconnect();
      }
      const delay = this.ctx.createGain(),
        reverb = this.ctx.createGain();
      source.connect(delay);
      source.connect(reverb);
      delay.connect(this.delay);
      reverb.connect(this.verb);
      this.sources.set(id, { source, delay, reverb });
      this.set(this.state);
    }
    set(raw) {
      this.state = settings(raw);
      const at = this.ctx.currentTime;
      this.delay.delayTime.setTargetAtTime(this.state.time, at, 0.03);
      this.feedback.gain.setTargetAtTime(
        this.state.enabled ? this.state.feedback : 0,
        at,
        0.01,
      );
      this.return.gain.setTargetAtTime(
        this.state.enabled ? this.state.level : 0,
        at,
        0.01,
      );
      for (const [id, node] of this.sources) {
        node.delay.gain.setTargetAtTime(
          this.state.enabled ? this.state.sends[id].delay : 0,
          at,
          0.01,
        );
        node.reverb.gain.setTargetAtTime(
          this.state.enabled ? this.state.sends[id].reverb : 0,
          at,
          0.01,
        );
      }
    }
  }
  root.MercuryEffects = { IDS, settings, SharedEffects };
})(globalThis);
