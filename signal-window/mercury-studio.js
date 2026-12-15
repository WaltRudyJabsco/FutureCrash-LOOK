/* A small four-track recorder and drum machine sharing Mercury Mix's audio. */
(function (root) {
  "use strict";
  const C = MercuryStudioCore,
    $ = (id) => document.getElementById(id),
    NAMES = ["Kick", "Snare", "Hat", "Percussion"];
  class MercuryStudio {
    constructor(api) {
      this.api = api;
      this.rate = 48000;
      this.title = "Mercury session";
      this.tracks = Array.from({ length: 4 }, (_, i) => C.track({}, i));
      this.tracks[0].armed = true;
      this.audio = Array(4).fill(null);
      this.samples = Array(4).fill(null);
      this.drums = C.settings();
      this.drums.patterns[0][0][0] = 1;
      this.drums.patterns[0][0][8] = 1;
      this.drums.patterns[0][1][4] = 1;
      this.drums.patterns[0][1][12] = 1;
      for (let s = 0; s < 16; s += 2) this.drums.patterns[0][2][s] = 0.7;
      this.position = 0;
      this.playing = false;
      this.recording = false;
      this.busy = false;
      this.undoAudio = null;
      this.sources = [];
      this.voices = new Set();
      this.noiseSeed = 7341;
      this.build();
      this.recovery = this.restoreCache();
      window.addEventListener("pagehide", () => {
        this.stopDrums();
        this.disconnectMic();
        if (this.node) this.node.port.postMessage({ type: "stop" });
      });
    }
    message(text, error = false) {
      $("studio-status").textContent = text;
      $("studio-status").classList.toggle("error", error);
    }
    guard(fn) {
      return (...args) =>
        Promise.resolve()
          .then(() => fn(...args))
          .catch((e) => {
            this.busy = false;
            this.renderTransport();
            this.message(e.message || String(e), true);
          });
    }
    build() {
      $("studio-main").innerHTML =
        `<header class="studio-heading"><div><span class="eyebrow">FOUR TRACKS. A SMALL WORLD.</span><h1>Mercury Studio</h1></div><label>Project<input id="studio-title" maxlength="120" value="Mercury session"></label></header>
  <div class="studio-toolbar"><button id="studio-save">Save project</button><label class="file-button">Open project<input id="studio-open" type="file" accept=".mercury" hidden></label><button id="studio-recover">Recover previous</button><button id="studio-export">Export tape WAV</button></div>
  <p id="studio-status" role="status">Make a beat, record a track, layer another. Audio stays in this browser; Save project makes a portable copy.</p>
  <section class="studio-transport" aria-label="Tape transport"><button id="tape-rewind">Rewind</button><button id="tape-play">Play tape</button><button id="tape-stop">Stop tape</button><button id="tape-record" class="tape-record">Record armed</button><button id="tape-undo" disabled>Undo last take</button><output id="tape-time">0:00</output><label>Position<input id="tape-position" type="range" min="0" max="120" step=".01" value="0"></label></section>
  <div class="studio-clock"><label>Tempo<input id="studio-bpm" type="number" min="40" max="240" value="120"></label><button id="studio-deck-tempo">Use deck tempo</button><button id="drums-play">Play drums</button><label><input id="drums-linked" type="checkbox" checked>Link drums to tape transport</label></div>
  <section id="tape-view"><div class="studio-loop"><label><input id="tape-loop" type="checkbox">Loop</label><label>In · seconds<input id="tape-in" type="number" min="0" max="119" step=".1" value="0"></label><label>Out · seconds<input id="tape-out" type="number" min=".1" max="120" step=".1" value="2"></label><button id="tape-bar">One bar here</button></div><div id="tape-tracks"></div><details class="studio-input"><summary>Microphone / audio interface</summary><p>Connect only when you want to record. Input monitoring is off to avoid feedback.</p><label>Input<select id="studio-mic"><option value="">Default microphone / interface</option></select></label><button id="studio-mic-connect">Connect microphone</button></details><p class="studio-note" id="tape-limit">Up to two minutes per track. Recording replaces the selected section; Undo restores the previous take. Tape runs at its recorded speed.</p></section>
  <section id="drums-view" hidden><header class="drums-heading"><h2>Sixteen steps</h2><label>Pattern<select id="drum-bank"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label><label>Swing<input id="drum-swing" type="range" min="0" max=".45" step=".01" value="0"></label><button id="drum-clear">Clear pattern</button><button id="drum-copy">Copy to next bank</button></header><p>Tap steps to write a beat. Tap a voice to audition. Use a captured sample pad for a different sound.</p><div id="drum-rows"></div><p class="studio-note">Drums keep playing when you return to Mix. Tempo and swing change the sequencer; recorded tape does not time-stretch.</p></section>`;
      document
        .querySelectorAll("[data-studio-tab]")
        .forEach((b) => (b.onclick = () => this.show(b.dataset.studioTab)));
      $("studio-title").onchange = () => {
        this.title = $("studio-title").value.slice(0, 120) || "Mercury session";
        this.cacheSoon();
      };
      $("studio-save").onclick = this.guard(() => this.saveProject());
      $("studio-open").onchange = this.guard((e) =>
        this.openFile(e.target.files[0]),
      );
      $("studio-recover").onclick = this.guard(() => this.recover());
      $("studio-export").onclick = this.guard(() => this.exportTape());
      $("tape-play").onclick = this.guard(() => this.play());
      $("tape-stop").onclick = this.guard(() => this.stop());
      $("tape-record").onclick = this.guard(() => this.record());
      $("tape-rewind").onclick = this.guard(async () => {
        await this.stop();
        this.seek(0);
      });
      $("tape-undo").onclick = this.guard(() => this.undo());
      $("tape-position").oninput = () =>
        this.seek(Number($("tape-position").value));
      for (const id of ["tape-loop", "tape-in", "tape-out"])
        $(id).onchange = this.guard(() => this.setLoop());
      $("tape-bar").onclick = this.guard(() => {
        if (this.recording)
          throw Error("Stop recording before changing the loop.");
        $("tape-in").value = this.position.toFixed(2);
        $("tape-out").value = Math.min(
          this.limitSeconds(),
          this.position + 240 / this.drums.bpm,
        ).toFixed(2);
        $("tape-loop").checked = true;
        this.setLoop();
      });
      $("studio-bpm").onchange = () => {
        this.drums.bpm = C.clamp(Number($("studio-bpm").value), 40, 240);
        $("studio-bpm").value = this.drums.bpm;
        this.cacheSoon();
      };
      $("studio-deck-tempo").onclick = () => {
        this.drums.bpm = C.clamp(this.api.tempo(), 40, 240);
        $("studio-bpm").value = this.drums.bpm;
        this.cacheSoon();
      };
      $("drums-play").onclick = this.guard(async () => {
        await this.ensure();
        if (this.drumTimer) this.stopDrums();
        else this.startDrums(this.ctx.currentTime + 0.06);
      });
      $("drums-linked").onchange = () => {
        this.drums.linked = $("drums-linked").checked;
        this.cacheSoon();
      };
      $("drum-bank").onchange = () => {
        this.drums.bank = Number($("drum-bank").value);
        this.renderDrums();
        this.cacheSoon();
      };
      $("drum-swing").oninput = () => {
        this.drums.swing = Number($("drum-swing").value);
        this.cacheSoon();
      };
      $("drum-clear").onclick = () => {
        this.drums.patterns[this.drums.bank] = Array.from({ length: 4 }, () =>
          Array(16).fill(0),
        );
        this.renderDrums();
        this.cacheSoon();
      };
      $("drum-copy").onclick = () => {
        const next = (this.drums.bank + 1) % 4;
        this.drums.patterns[next] = this.drums.patterns[this.drums.bank].map(
          (row) => row.slice(),
        );
        this.drums.bank = next;
        $("drum-bank").value = next;
        this.renderDrums();
        this.cacheSoon();
      };
      $("studio-mic-connect").onclick = this.guard(() => this.connectMic());
      this.buildTracks();
      this.buildDrums();
      for (const label of $("studio-main").querySelectorAll(".file-button")) {
        label.tabIndex = 0;
        label.setAttribute("role", "button");
        label.onkeydown = (event) => {
          if (["Enter", " "].includes(event.key)) {
            event.preventDefault();
            label.querySelector('input[type="file"]').click();
          }
        };
      }
      this.renderTransport();
    }
    show(view) {
      document.body.classList.toggle("studio-open", view !== "mix");
      $("mix-main").hidden = view !== "mix";
      $("studio-main").hidden = view === "mix";
      $("tape-view").hidden = view !== "tape";
      $("drums-view").hidden = view !== "drums";
      document
        .querySelectorAll("[data-studio-tab]")
        .forEach((b) =>
          b.setAttribute("aria-pressed", String(b.dataset.studioTab === view)),
        );
    }
    buildTracks() {
      const root = $("tape-tracks");
      root.replaceChildren();
      this.trackUI = [];
      for (let i = 0; i < 4; i++) {
        const el = document.createElement("article");
        el.className = "tape-track";
        el.innerHTML = `<div class="tape-track-head"><span class="track-number">${i + 1}</span><input class="track-name" aria-label="Track ${i + 1} name" maxlength="80"><button class="arm" aria-pressed="false">Arm</button><button class="mute" aria-pressed="false">Mute</button><button class="solo" aria-pressed="false">Solo</button></div><canvas width="900" height="70" aria-label="Track ${i + 1} waveform"></canvas><div class="tape-track-controls"><label>Record from<select class="input"><option value="drums">Drums</option><option value="deck-a">Mix deck A</option><option value="deck-b">Mix deck B</option><option value="pads">Sample pads</option><option value="mix">Complete mix</option><option value="mic">Microphone / interface</option><option value="effects">Effects return</option></select></label><label>Level<input class="level" type="range" min="0" max="1.5" step=".01"></label><label>Pan<input class="pan" type="range" min="-1" max="1" step=".01"></label><label>Space<input class="send" type="range" min="0" max="1" step=".01"></label><label class="file-button">Import audio<input class="import" type="file" accept="audio/*" hidden></label><button class="export-track">WAV</button><output class="track-duration">Empty</output></div>`;
        const q = (s) => el.querySelector(s);
        this.trackUI.push(el);
        root.append(el);
        q(".track-name").onchange = () => {
          this.tracks[i].name = q(".track-name").value.slice(0, 80);
          this.cacheSoon();
        };
        for (const key of ["armed", "mute", "solo"])
          q(key === "armed" ? ".arm" : "." + key).onclick = () => {
            if (this.recording && key === "armed") return;
            this.tracks[i][key] = !this.tracks[i][key];
            this.renderTrack(i);
            this.mixLevels();
            this.cacheSoon();
          };
        q(".input").onchange = () => {
          if (!this.recording) this.tracks[i].input = q(".input").value;
          this.cacheSoon();
        };
        for (const key of ["level", "pan", "send"])
          q("." + key).oninput = () => {
            this.tracks[i][key] = Number(q("." + key).value);
            this.mixLevels();
            this.cacheSoon();
          };
        q(".import").onchange = this.guard((e) =>
          this.importTrack(i, e.target.files[0]),
        );
        q(".export-track").onclick = this.guard(() => this.exportTrack(i));
        this.renderTrack(i);
      }
    }
    renderTrack(i) {
      const el = this.trackUI[i],
        t = this.tracks[i],
        q = (s) => el.querySelector(s);
      q(".track-name").value = t.name;
      q(".input").value = t.input;
      for (const k of ["level", "pan", "send"]) q("." + k).value = t[k];
      for (const k of ["armed", "mute", "solo"])
        q(k === "armed" ? ".arm" : "." + k).setAttribute(
          "aria-pressed",
          String(t[k]),
        );
      q(".track-duration").textContent = this.audio[i]
        ? this.time(this.audio[i].left.length / this.rate)
        : "Empty";
      this.draw(i);
    }
    draw(i) {
      const canvas = this.trackUI[i]?.querySelector("canvas");
      if (!canvas) return;
      const c = canvas.getContext("2d"),
        clip = this.audio[i];
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.strokeStyle = ["#d5ae70", "#69c8c0", "#d19ed8", "#f58e7f"][i];
      c.beginPath();
      if (clip) {
        for (let x = 0; x < canvas.width; x++) {
          const start = Math.floor((x * clip.left.length) / canvas.width),
            end = Math.max(
              start + 1,
              Math.floor(((x + 1) * clip.left.length) / canvas.width),
            );
          let peak = 0;
          const stride = Math.max(1, Math.floor((end - start) / 24));
          for (let j = start; j < end; j += stride)
            peak = Math.max(peak, Math.abs(clip.left[j] || 0));
          c.moveTo(x, 35 - peak * 32);
          c.lineTo(x, 35 + peak * 32);
        }
      }
      c.stroke();
    }
    buildDrums() {
      const root = $("drum-rows");
      this.stepButtons = [];
      this.drumUI = [];
      for (let r = 0; r < 4; r++) {
        const el = document.createElement("div");
        el.className = "drum-row";
        const header = document.createElement("div");
        header.className = "drum-voice";
        const hit = document.createElement("button");
        hit.textContent = NAMES[r];
        hit.onclick = this.guard(async () => {
          await this.ensure();
          this.hit(r, this.ctx.currentTime, 1);
        });
        const pick = document.createElement("select");
        pick.setAttribute("aria-label", NAMES[r] + " sound");
        for (let i = -1; i < 16; i++) {
          const o = document.createElement("option");
          o.value = i;
          o.textContent = i < 0 ? "Built-in" : "Sample pad " + (i + 1);
          pick.append(o);
        }
        pick.onchange = this.guard(async () => {
          if (pick.value === "sample" && this.samples[r]) return;
          await this.ensure();
          const n = Number(pick.value);
          if (n < 0) this.samples[r] = null;
          else {
            const slot = this.api.pad(n);
            if (!slot) {
              pick.value = this.samples[r] ? "sample" : -1;
              throw Error("Capture that sample pad first.");
            }
            this.samples[r] = {
              left: slot.left.slice(),
              right: slot.right.slice(),
            };
          }
          this.drumBuffers[r] = null;
          pick.querySelector('option[value="sample"]')?.remove();
          this.cacheSoon();
        });
        const level = document.createElement("input");
        level.type = "range";
        level.min = 0;
        level.max = 1;
        level.step = 0.01;
        level.value = this.drums.voices[r].level;
        level.setAttribute("aria-label", NAMES[r] + " level");
        level.oninput = () => {
          this.drums.voices[r].level = Number(level.value);
          this.cacheSoon();
        };
        header.append(hit, pick, level);
        el.append(header);
        const grid = document.createElement("div");
        grid.className = "drum-steps";
        this.stepButtons[r] = [];
        for (let s = 0; s < 16; s++) {
          const b = document.createElement("button");
          b.textContent = s + 1;
          b.setAttribute("aria-label", NAMES[r] + " step " + (s + 1));
          b.onclick = () => {
            const row = this.drums.patterns[this.drums.bank][r];
            row[s] = row[s] ? 0 : 1;
            this.renderDrums();
            this.cacheSoon();
          };
          grid.append(b);
          this.stepButtons[r].push(b);
        }
        el.append(grid);
        root.append(el);
        this.drumUI.push({ pick, level });
      }
      this.renderDrums();
    }
    renderDrums() {
      for (let r = 0; r < 4; r++) {
        for (let s = 0; s < 16; s++)
          this.stepButtons[r][s].setAttribute(
            "aria-pressed",
            String(!!this.drums.patterns[this.drums.bank][r][s]),
          );
        this.drumUI[r].level.value = this.drums.voices[r].level;
      }
    }
    time(s) {
      return (
        Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0")
      );
    }
    limitSeconds() {
      return Math.min(C.MAX_SECONDS, C.MAX_FRAMES / this.rate);
    }
    renderTransport() {
      $("tape-time").textContent =
        this.time(this.position) + (this.recording ? " · RECORDING" : "");
      $("tape-position").value = this.position;
      $("tape-position").max = this.limitSeconds();
      $("tape-record").setAttribute("aria-pressed", String(this.recording));
      $("tape-play").setAttribute("aria-pressed", String(this.playing));
      $("tape-undo").disabled = !this.undoAudio || this.recording || this.busy;
      for (const id of [
        "studio-open",
        "studio-recover",
        "studio-save",
        "studio-export",
        "tape-record",
        "tape-play",
      ])
        $(id).disabled = this.busy || (this.recording && id !== "tape-record");
      for (const el of this.trackUI || [])
        for (const q of [".arm", ".input", ".import"])
          el.querySelector(q).disabled = this.recording || this.busy;
    }
    async ensure() {
      if (this.ready) {
        await this.api.ensure();
        return this.ready;
      }
      this.ready = this.init().catch((e) => {
        this.ready = null;
        throw e;
      });
      return this.ready;
    }
    async init() {
      await this.recovery;
      const ctx = await this.api.ensure();
      this.ctx = ctx;
      const previous = this.rate;
      this.rate = ctx.sampleRate;
      if (previous !== this.rate) {
        this.audio = this.audio.map((c) => C.resample(c, previous, this.rate));
        this.samples = this.samples.map((c) =>
          C.resample(c, previous, this.rate, this.rate * 8),
        );
      }
      await ctx.audioWorklet.addModule(
        this.api.workletURL?.() || "/mix/assets/mercury-studio-worklet.js",
      );
      this.node = new AudioWorkletNode(ctx, "mercury-tape", {
        numberOfInputs: 4,
        numberOfOutputs: 4,
        outputChannelCount: [2, 2, 2, 2],
        channelCount: 2,
        channelCountMode: "explicit",
      });
      this.drumBus = ctx.createGain();
      this.drumBus.gain.value = 0.75;
      this.drumBus.connect(this.api.output());
      this.api.effectsSource?.("drums", this.drumBus);
      this.drumBuffers = Array(4).fill(null);
      this.builtins = NAMES.map((_, i) => this.synth(i));
      const reverb = ctx.createConvolver();
      reverb.buffer = this.api.impulse();
      const wet = ctx.createGain();
      wet.gain.value = 0.4;
      reverb.connect(wet);
      wet.connect(this.api.output());
      this.channels = [];
      for (let i = 0; i < 4; i++) {
        const pan = ctx.createStereoPanner(),
          gain = ctx.createGain(),
          send = ctx.createGain();
        this.node.connect(gain, i);
        gain.connect(pan);
        pan.connect(this.api.output());
        this.api.effectsSource?.("tape-" + i, pan);
        pan.connect(send);
        send.connect(reverb);
        this.channels.push({ pan, gain, send });
        this.loadTrack(i);
      }
      this.node.port.onmessage = ({ data }) => {
        if (data.type === "position") {
          this.position = data.seconds;
          this.playing = data.playing;
          this.renderTransport();
        }
        if (data.type === "ended") {
          this.playing = false;
          this.recording = false;
          if (this.drums.linked) this.stopDrums();
          this.node.port.postMessage({ type: "snapshot" });
        }
        if (data.type === "snapshot") {
          this.audio = data.tracks;
          this.position = data.position;
          this.recording = false;
          this.playing = false;
          this.busy = false;
          this.audio.forEach((_, i) => this.renderTrack(i));
          this.renderTransport();
          this.cacheSoon();
          this.snapshotResolve?.();
          this.snapshotResolve = null;
          this.message(
            "Tape stopped. Your take is ready; Undo last take restores the previous audio.",
          );
        }
      };
      this.mixLevels();
      $("tape-limit").textContent =
        "Up to " +
        Math.floor(this.limitSeconds()) +
        " seconds per track. Recording replaces the selected section; Undo restores the previous take. Tape stays at its recorded speed.";
      return ctx;
    }
    loadTrack(i) {
      this.node?.port.postMessage({
        type: "load",
        index: i,
        clip: this.audio[i],
      });
    }
    mixLevels() {
      if (!this.channels) return;
      const solo = this.tracks.some((t) => t.solo);
      this.channels.forEach((ch, i) => {
        const t = this.tracks[i];
        ch.gain.gain.setTargetAtTime(
          t.mute || (solo && !t.solo) ? 0 : t.level,
          this.ctx.currentTime,
          0.01,
        );
        ch.pan.pan.setTargetAtTime(t.pan, this.ctx.currentTime, 0.01);
        ch.send.gain.setTargetAtTime(t.send, this.ctx.currentTime, 0.01);
      });
    }
    setLoop() {
      if (this.recording)
        throw Error("Stop recording before changing the loop.");
      const a = Number($("tape-in").value),
        b = Number($("tape-out").value);
      if (
        $("tape-loop").checked &&
        (!Number.isFinite(a) ||
          !Number.isFinite(b) ||
          a < 0 ||
          b <= a + 0.01 ||
          b > this.limitSeconds())
      )
        throw Error("Choose loop points within this tape, with Out after In.");
      this.node?.port.postMessage({
        type: "loop",
        start: $("tape-loop").checked ? a * this.rate : null,
        end: b * this.rate,
      });
      if ($("tape-loop").checked && (this.position < a || this.position >= b))
        this.seek(a);
    }
    seek(seconds) {
      if (this.recording || this.busy) return;
      this.position = C.clamp(seconds, 0, this.limitSeconds() - 0.01);
      this.node?.port.postMessage({
        type: "seek",
        frame: this.position * this.rate,
      });
      this.renderTransport();
    }
    async play() {
      if (this.busy || this.recording) return;
      await this.ensure();
      if (this.busy || this.recording) return;
      this.setLoop();
      if (
        this.position >=
        Math.max(
          ...this.audio.map((c) => (c?.left.length || 0) / this.rate),
          0.01,
        )
      )
        this.seek($("tape-loop").checked ? Number($("tape-in").value) : 0);
      const at = this.ctx.currentTime + 0.1;
      this.node.port.postMessage({ type: "play", at: at * this.rate });
      this.playing = true;
      // Do not double a beat already printed to tape. A manually running beat
      // can follow transport; recording a drum source starts it automatically.
      if (this.drums.linked && this.drumTimer) this.startDrums(at);
      this.renderTransport();
    }
    async record() {
      if (this.recording) return this.stop();
      if (this.busy) return;
      await this.ensure();
      if (this.busy || this.recording) return;
      if (!this.tracks.some((t) => t.armed))
        throw Error("Arm at least one tape track.");
      const sources = this.api.sources();
      sources.drums = this.drumBus;
      sources.mic = this.micSource;
      sources.effects = this.api.effectsReturn?.();
      const routes = this.tracks.map((t) =>
        t.armed ? sources[t.input] : null,
      );
      for (let i = 0; i < 4; i++)
        if (this.tracks[i].armed && !routes[i])
          throw Error(
            "Track " +
              (i + 1) +
              ": connect or load " +
              this.tracks[i].input +
              " before recording.",
          );
      for (const { source, index } of this.sources)
        source.disconnect(this.node, 0, index);
      this.sources = [];
      routes.forEach((source, index) => {
        if (source) {
          source.connect(this.node, 0, index);
          this.sources.push({ source, index });
        }
      });
      this.undoAudio = this.audio.slice();
      this.setLoop();
      if (this.position >= this.limitSeconds() - 0.01) this.seek(0);
      const at = this.ctx.currentTime + 0.1;
      this.node.port.postMessage({
        type: "record",
        armed: this.tracks.map((t) => t.armed),
        at: at * this.rate,
      });
      this.recording = true;
      this.playing = true;
      if (
        this.drums.linked &&
        (this.drumTimer ||
          this.tracks.some((t) => t.armed && t.input === "drums"))
      )
        this.startDrums(at);
      this.renderTransport();
      this.message(
        "Recording armed tracks. Stop keeps the take; Undo restores overwritten audio.",
      );
    }
    async stop(force = false) {
      if (!this.node) return;
      if (this.busy && !force) return;
      this.busy = true;
      this.recording = false;
      this.playing = false;
      if (this.drums.linked) this.stopDrums();
      this.renderTransport();
      await new Promise((resolve, reject) => {
        this.snapshotResolve = resolve;
        this.node.port.postMessage({ type: "stop" });
        setTimeout(() => {
          if (this.snapshotResolve === resolve) {
            this.snapshotResolve = null;
            this.busy = false;
            this.renderTransport();
            reject(
              Error(
                "Tape did not acknowledge stop. Keep this page open and save once it responds.",
              ),
            );
          }
        }, 5000);
      });
    }
    async undo() {
      if (this.recording || this.busy || !this.undoAudio) return;
      await this.stop();
      const audio = this.audio;
      this.audio = this.undoAudio;
      this.undoAudio = audio;
      this.audio.forEach((_, i) => {
        this.loadTrack(i);
        this.renderTrack(i);
      });
      this.cacheSoon();
      this.message("Take restored. Undo again toggles the two versions.");
    }
    synth(which) {
      const ctx = this.ctx,
        length = Math.round(ctx.sampleRate * [0.5, 0.24, 0.065, 0.3][which]),
        b = ctx.createBuffer(2, length, ctx.sampleRate);
      let seed = 9137 + which;
      for (let i = 0; i < length; i++) {
        const t = i / ctx.sampleRate;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = seed / 2147483648 - 1;
        const v =
          which === 0
            ? Math.sin(2 * Math.PI * (48 * t + 8 * (1 - Math.exp(-t * 35)))) *
              Math.exp(-t * 10)
            : which === 1
              ? (noise * 0.7 + Math.sin(2 * Math.PI * 180 * t) * 0.3) *
                Math.exp(-t * 22)
              : which === 2
                ? noise * Math.exp(-t * 80)
                : Math.sin(
                    2 * Math.PI * (160 * t + 3 * (1 - Math.exp(-t * 25))),
                  ) * Math.exp(-t * 17);
        for (let c = 0; c < 2; c++) b.getChannelData(c)[i] = v * 0.7;
      }
      return b;
    }
    hit(row, at, velocity) {
      let buffer = this.drumBuffers[row];
      if (!buffer) {
        const sample = this.samples[row];
        if (sample) {
          buffer = this.ctx.createBuffer(2, sample.left.length, this.rate);
          buffer.copyToChannel(sample.left, 0);
          buffer.copyToChannel(sample.right, 1);
        } else buffer = this.builtins[row];
        this.drumBuffers[row] = buffer;
      }
      const source = this.ctx.createBufferSource(),
        gain = this.ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = velocity * this.drums.voices[row].level;
      source.connect(gain);
      gain.connect(this.drumBus);
      this.voices.add(source);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        this.voices.delete(source);
      };
      source.start(at);
    }
    startDrums(at) {
      this.stopDrums();
      this.nextStep = 0;
      this.nextTime = at;
      this.drumTimer = setInterval(() => this.schedule(), 25);
      this.schedule();
      $("drums-play").textContent = "Stop drums";
    }
    schedule() {
      const now = this.ctx.currentTime;
      if (this.nextTime < now - 0.1) this.nextTime = now + 0.02;
      while (this.nextTime < now + 0.12) {
        const step = this.nextStep;
        for (let r = 0; r < 4; r++) {
          const velocity = this.drums.patterns[this.drums.bank][r][step];
          if (velocity) this.hit(r, this.nextTime, velocity);
        }
        const delay = Math.max(0, (this.nextTime - now) * 1000),
          epoch = this.drumEpoch;
        setTimeout(() => {
          if (epoch !== this.drumEpoch) return;
          for (const row of this.stepButtons)
            row.forEach((b, i) => b.classList.toggle("step-now", i === step));
        }, delay);
        const interval = 60 / this.drums.bpm / 4;
        this.nextTime +=
          interval * (step % 2 ? 1 - this.drums.swing : 1 + this.drums.swing);
        this.nextStep = (step + 1) % 16;
      }
    }
    stopDrums() {
      clearInterval(this.drumTimer);
      this.drumTimer = null;
      this.drumEpoch = (this.drumEpoch || 0) + 1;
      for (const voice of this.voices) {
        try {
          voice.stop();
        } catch {}
      }
      this.voices.clear();
      if ($("drums-play")) $("drums-play").textContent = "Play drums";
      for (const row of this.stepButtons || [])
        for (const b of row) b.classList.remove("step-now");
    }
    async connectMic() {
      if (this.micStream) {
        this.disconnectMic();
        return;
      }
      await this.ensure();
      const id = $("studio-mic").value;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          ...(id ? { deviceId: { exact: id } } : {}),
        },
      });
      this.micStream = stream;
      for (const track of stream.getAudioTracks())
        track.onended = () => {
          this.message(
            "Microphone disconnected; stop the take before reconnecting.",
            true,
          );
        };
      this.micSource = this.ctx.createMediaStreamSource(stream);
      $("studio-mic-connect").textContent = "Disconnect microphone";
      const devices = await navigator.mediaDevices.enumerateDevices();
      for (const device of devices.filter((d) => d.kind === "audioinput")) {
        if (
          [...$("studio-mic").options].some((o) => o.value === device.deviceId)
        )
          continue;
        const o = document.createElement("option");
        o.value = device.deviceId;
        o.textContent = device.label || "Audio input";
        $("studio-mic").append(o);
      }
      this.message(
        "Microphone connected. Arm a track with Microphone / interface to record; input monitoring stays off.",
      );
    }
    disconnectMic() {
      this.micStream?.getTracks().forEach((t) => t.stop());
      this.micStream = null;
      this.micSource = null;
      if ($("studio-mic-connect"))
        $("studio-mic-connect").textContent = "Connect microphone";
    }
    async importTrack(i, file) {
      if (!file) return;
      if (this.recording || this.busy)
        throw Error("Stop tape before importing.");
      this.busy = true;
      this.renderTransport();
      try {
        await this.ensure();
        await this.stop(true);
        this.busy = true;
        this.renderTransport();
        if (file.size > 48 * 1024 * 1024)
          throw Error("Choose an audio file under 48 MB.");
        const buffer = await this.ctx.decodeAudioData(await file.arrayBuffer());
        if (buffer.duration > this.limitSeconds())
          throw Error("Choose a track within this tape’s length limit.");
        this.undoAudio = this.audio.slice();
        this.audio[i] = {
          left: buffer.getChannelData(0).slice(),
          right: buffer
            .getChannelData(Math.min(1, buffer.numberOfChannels - 1))
            .slice(),
        };
        this.loadTrack(i);
        this.renderTrack(i);
        this.cacheSoon();
      } finally {
        this.busy = false;
        this.renderTransport();
      }
    }
    project() {
      return {
        title: this.title,
        rate: this.rate,
        tracks: this.tracks,
        drums: this.drums,
        audio: this.audio,
        samples: this.samples,
      };
    }
    download(data, name, type) {
      const url = URL.createObjectURL(new Blob([data], { type })),
        a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    async saveProject() {
      if (this.recording || this.busy)
        throw Error("Stop recording before saving.");
      this.download(
        C.pack(this.project()),
        "Mercury Studio.mercury",
        "application/octet-stream",
      );
      this.message(
        "Project exported with all four tracks, drum samples, patterns and mixer settings.",
      );
    }
    async openFile(file) {
      if (!file) return;
      if (this.recording || this.busy)
        throw Error("Stop tape before opening a project.");
      if (file.size > C.MAX_BYTES) throw Error("Project file is too large.");
      this.busy = true;
      this.renderTransport();
      try {
        const project = C.unpack(await file.arrayBuffer());
        await this.stop(true);
        this.busy = true;
        this.renderTransport();
        let backupFile = false;
        const previous = C.pack(this.project());
        try {
          await this.putCache("previous", previous);
        } catch {
          this.download(
            previous,
            "Previous Mercury session.mercury",
            "application/octet-stream",
          );
          backupFile = true;
        }
        await this.applyProject(project);
        if (backupFile)
          this.message(
            "Project opened. Browser recovery is unavailable; a backup of the previous project was exported to a file.",
          );
        $("studio-open").value = "";
      } finally {
        this.busy = false;
        this.renderTransport();
      }
    }
    async applyProject(p) {
      this.stopDrums();
      this.disconnectMic();
      if (this.ctx && p.rate !== this.ctx.sampleRate) {
        p.audio = p.audio.map((c) =>
          C.resample(c, p.rate, this.ctx.sampleRate),
        );
        p.samples = p.samples.map((c) =>
          C.resample(c, p.rate, this.ctx.sampleRate, this.ctx.sampleRate * 8),
        );
        p.rate = this.ctx.sampleRate;
      }
      Object.assign(this, {
        title: p.title,
        rate: p.rate,
        tracks: p.tracks,
        drums: p.drums,
        audio: p.audio,
        samples: p.samples,
        position: 0,
        undoAudio: null,
      });
      this.drumBuffers = Array(4).fill(null);
      $("studio-title").value = this.title;
      $("studio-bpm").value = this.drums.bpm;
      $("drum-bank").value = this.drums.bank;
      $("drum-swing").value = this.drums.swing;
      $("drums-linked").checked = this.drums.linked;
      for (let i = 0; i < 4; i++) {
        this.loadTrack(i);
        this.renderTrack(i);
        this.drumUI[i].pick.querySelector('option[value="sample"]')?.remove();
        if (this.samples[i]) {
          const o = document.createElement("option");
          o.value = "sample";
          o.textContent = "Saved sample";
          this.drumUI[i].pick.append(o);
          this.drumUI[i].pick.value = "sample";
        } else this.drumUI[i].pick.value = -1;
      }
      this.mixLevels();
      this.renderDrums();
      // Project opening holds the edit lock, so bypass the public seek guard.
      this.node?.port.postMessage({ type: "seek", frame: 0 });
      this.renderTransport();
      this.cacheSoon();
      this.message("Project opened. Audio is stopped and ready.");
    }
    async exportTrack(i) {
      const c = this.audio[i];
      if (!c) throw Error("That track is empty.");
      this.download(
        C.wav(c, this.rate),
        "Mercury track " + (i + 1) + ".wav",
        "audio/wav",
      );
    }
    async exportTape() {
      if (this.recording || this.busy)
        throw Error("Stop tape before exporting.");
      await this.ensure();
      const length = Math.max(...this.audio.map((c) => c?.left.length || 0));
      if (!length) throw Error("Record or import a tape track first.");
      this.message("Rendering tape mix…");
      const offline = new OfflineAudioContext(2, length, this.rate),
        verb = offline.createConvolver(),
        wet = offline.createGain();
      await this.ensure();
      verb.buffer = this.api.impulse();
      wet.gain.value = 0.4;
      verb.connect(wet);
      wet.connect(offline.destination);
      const solo = this.tracks.some((t) => t.solo);
      this.audio.forEach((c, i) => {
        if (!c) return;
        const t = this.tracks[i];
        if (t.mute || (solo && !t.solo)) return;
        const buffer = offline.createBuffer(2, c.left.length, this.rate);
        buffer.copyToChannel(c.left, 0);
        buffer.copyToChannel(c.right, 1);
        const source = offline.createBufferSource(),
          gain = offline.createGain(),
          pan = offline.createStereoPanner(),
          send = offline.createGain();
        source.buffer = buffer;
        gain.gain.value = t.level;
        pan.pan.value = t.pan;
        send.gain.value = t.send;
        source.connect(gain);
        gain.connect(pan);
        pan.connect(offline.destination);
        pan.connect(send);
        send.connect(verb);
        source.start();
      });
      const rendered = await offline.startRendering();
      this.download(
        C.wav(
          {
            left: rendered.getChannelData(0),
            right: rendered.getChannelData(1),
          },
          this.rate,
        ),
        "Mercury tape mix.wav",
        "audio/wav",
      );
      this.message(
        "Tape mix exported as stereo WAV. Live drums must be recorded to tape to appear in this export.",
      );
    }
    async db() {
      if (!this.database)
        this.database = new Promise((resolve, reject) => {
          const r = indexedDB.open("mercury-studio", 1);
          r.onupgradeneeded = () => r.result.createObjectStore("projects");
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
      return this.database;
    }
    async putCache(key, value) {
      const db = await this.db();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("projects", "readwrite");
        tx.objectStore("projects").put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () =>
          reject(tx.error || Error("Project storage transaction aborted."));
      });
    }
    async getCache(key) {
      const db = await this.db();
      return new Promise((resolve, reject) => {
        const r = db.transaction("projects").objectStore("projects").get(key);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    cacheSoon() {
      clearTimeout(this.cacheTimer);
      this.cacheTimer = setTimeout(() => {
        if (!this.recording && !this.busy)
          this.putCache("current", C.pack(this.project())).catch(() =>
            this.message(
              "Browser storage unavailable. Use Save project to keep your work.",
              true,
            ),
          );
      }, 700);
    }
    async restoreCache() {
      this.busy = true;
      this.renderTransport();
      try {
        const data = await this.getCache("current");
        if (data) await this.applyProject(C.unpack(data));
      } catch {
        this.message(
          "Local project recovery unavailable. Save project keeps a portable copy.",
          true,
        );
      } finally {
        this.busy = false;
        this.renderTransport();
      }
    }
    async recover() {
      if (this.recording || this.busy)
        throw Error("Stop tape before recovering.");
      this.busy = true;
      this.renderTransport();
      try {
        const data = await this.getCache("previous");
        if (!data) throw Error("No previous opened project is saved here.");
        const previous = C.unpack(data);
        await this.stop(true);
        this.busy = true;
        this.renderTransport();
        await this.putCache("previous", C.pack(this.project()));
        await this.applyProject(previous);
      } finally {
        this.busy = false;
        this.renderTransport();
      }
    }
  }
  root.MercuryStudio = MercuryStudio;
})(globalThis);
