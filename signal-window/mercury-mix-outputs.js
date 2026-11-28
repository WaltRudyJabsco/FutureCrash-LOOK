/* Output selection stays at the edges; master/recording graphs are untouched. */
(function (root) {
  "use strict";
  class MercuryOutputs {
    constructor(api) {
      this.api = api;
      this.main = "";
      this.cue = "";
      this.devices = [];
      this.$ = (id) => document.getElementById(id);
      this.busy = false;
      this.pending = Promise.resolve();
      for (const kind of ["main", "cue"])
        this.$(kind + "-device").onchange = (event) =>
          this.select(kind, event.target.value).catch((error) => {
            this.$(kind + "-device").value = this[kind];
            this.message(error.message);
          });
      this.$("choose-main").onclick = () => this.choose("main");
      this.$("choose-headphones").onclick = () => this.choose("cue");
      this.$("outputs-refresh").onclick = () =>
        this.refresh().catch((e) => this.message(e.message));
      for (const kind of ["main", "cue"])
        this.$("test-" + kind).onclick = () =>
          this.test(kind).catch((e) => this.message(e.message));
      navigator.mediaDevices?.addEventListener?.("devicechange", () =>
        this.refresh(true).catch((e) => this.message(e.message)),
      );
    }
    message(text) {
      this.$("outputs-status").textContent = text;
    }
    async choose(kind) {
      try {
        if (!navigator.mediaDevices?.selectAudioOutput)
          throw Error(
            "This browser has no output chooser. Available authorized devices are listed below.",
          );
        const device = await navigator.mediaDevices.selectAudioOutput();
        await this.select(kind, device.deviceId, device.label);
        await this.refresh();
      } catch (e) {
        this.message(e.message);
      }
    }
    select(kind, id, label = "") {
      this.pending = this.pending
        .catch(() => {})
        .then(() => this.apply(kind, id, label));
      return this.pending;
    }
    async apply(kind, id, label = "") {
      const ctx = await this.api.ensure();
      if (kind === "main") {
        if (typeof ctx.setSinkId !== "function" && id)
          throw Error(
            "MAIN device selection is unavailable in this browser; use the system output.",
          );
        if (typeof ctx.setSinkId === "function") await ctx.setSinkId(id);
        this.main = id;
        await this.api.syncPreview();
      } else {
        await this.api.cue(id);
        this.cue = id;
      }
      this.$(kind + "-device").value = id;
      this.message(
        kind.toUpperCase() +
          " OUT · " +
          (label ||
            this.devices.find((d) => d.deviceId === id)?.label ||
            (id ? "selected device" : "system default")),
      );
    }
    async refresh(disconnection = false) {
      if (this.busy) return;
      this.busy = true;
      try {
        this.devices = (
          (await navigator.mediaDevices?.enumerateDevices?.()) || []
        ).filter((d) => d.kind === "audiooutput");
        // Unlabelled results can mean withheld browser permission, not unplugging.
        const reliable = this.devices.some((d) => d.label);
        for (const kind of ["main", "cue"]) {
          const select = this.$(kind + "-device"),
            chosen = this[kind];
          select.replaceChildren();
          const add = (id, name) => {
            const o = document.createElement("option");
            o.value = id;
            o.textContent = name;
            select.append(o);
          };
          add("", kind === "main" ? "System default" : "Off / normal preview");
          this.devices.forEach((d, i) => {
            if (d.deviceId)
              add(d.deviceId, d.label || "Audio output " + (i + 1));
          });
          if (chosen && !this.devices.some((d) => d.deviceId === chosen)) {
            if (disconnection && reliable) {
              if (kind === "cue") this.api.stopPreview();
              await this.select(kind, "");
              this.message(
                kind.toUpperCase() +
                  " output disconnected. " +
                  (kind === "main"
                    ? "Using the system default."
                    : "Cue and crate preview stopped."),
              );
            } else add(chosen, "Selected output");
          }
          select.value = this[kind];
        }
        const ctx = this.api.context();
        const chooser = !!navigator.mediaDevices?.selectAudioOutput;
        this.$("choose-main").disabled = !chooser;
        this.$("choose-headphones").disabled = !chooser;
        this.$("main-device").disabled = ctx
          ? typeof ctx.setSinkId !== "function"
          : !(
              "setSinkId" in
              ((root.AudioContext || root.webkitAudioContext)?.prototype || {})
            );
        this.$("cue-device").disabled = !(
          "setSinkId" in HTMLMediaElement.prototype
        );
        this.$("choose-main").disabled ||= this.$("main-device").disabled;
        this.$("choose-headphones").disabled ||= this.$("cue-device").disabled;
        if (!chooser)
          this.message(
            "Use the system output or listed authorized devices. This browser does not offer an output chooser.",
          );
      } finally {
        this.busy = false;
      }
    }
    async test(kind) {
      const ctx = await this.api.ensure();
      if (kind === "cue" && !this.cue)
        throw Error("Choose CUE OUT before testing headphones.");
      const oscillator = ctx.createOscillator(),
        gain = ctx.createGain(),
        now = ctx.currentTime;
      oscillator.frequency.value = kind === "main" ? 440 : 660;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.035, now + 0.015);
      gain.gain.linearRampToValueAtTime(0, now + 0.22);
      oscillator.connect(gain);
      gain.connect(kind === "main" ? ctx.destination : this.api.cueBus());
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start();
      oscillator.stop(now + 0.25);
      this.message(kind.toUpperCase() + " OUT · short test tone");
    }
  }
  root.MercuryOutputs = MercuryOutputs;
})(globalThis);
