/* Mercury Mix: the Fabric supplies records; this device performs the mix. */
"use strict";
const D = MercuryDSP,
  $ = (id) => document.getElementById(id),
  MAX_FILE_BYTES = 48 * 1024 * 1024,
  MAX_TRACK_SECONDS = 480,
  SOURCE_RATE = 32000,
  MAX_RECORD_SECONDS = 1800;
const STANDALONE =
  document.querySelector('meta[name="mercury-standalone"]')?.content === "true";
const assetURL = (name) =>
  new URL(
    (document.querySelector('meta[name="mercury-assets"]')?.content ||
      "/mix/assets/") + name,
    document.baseURI,
  ).href;
const SCRATCH_STARTERS = Object.freeze([
  {
    file: "mercury-scratch-shouts.mp3",
    title: "Scratch shouts",
    sounds: ["Yo", "Fresh", "Yeah", "Hit it"],
  },
  {
    file: "mercury-scratch-phrases.mp3",
    title: "Scratch phrases",
    sounds: [
      "Check it out",
      "Break it down",
      "Bring the beat in",
      "Here we go",
    ],
  },
]);
function starterTrack(index) {
  const row = SCRATCH_STARTERS[index];
  if (!row) throw Error("Unknown scratch starter.");
  return {
    kind: "starter",
    starter: index,
    title: row.title,
    artist: "Producer Space · CC0 · Mercury edit",
    audio_url: assetURL(row.file),
  };
}
function starterMarks(index) {
  const row = SCRATCH_STARTERS[index];
  return {
    cues: [0.05, 3.05, 6.05, 9.05],
    scratchSpans: index ? [0.7, 0.6, 0.75, 0.6] : [0.35, 0.5, 0.4, 0.4],
    scratchSettings: [0, 1, 2, 3].map((i) => ({
      release: "finish",
      pace: i === 1 ? 0.85 : 1,
      feel: 0.02,
    })),
    scratchSlot: 0,
    note: row.sounds.map((s, i) => i + 1 + ": " + s).join(" · "),
  };
}
const records = new MercurySession.RecordStore();
let effectsState = MercuryEffects.settings(),
  projectBusy = false,
  pendingLocalDecks = new Map();
const defaults = {
  hand: "left",
  curve: "smooth",
  release: "latch",
  hamster: false,
  theme: "night",
  keyboard: "moves",
  pace: 1,
  feel: 0.03,
  scratchRelease: "finish",
  padLayout: "keyboard",
};
let prefs = readPrefs(),
  selected = 0,
  crossfade = 0.5,
  library = [],
  libraryLimit = 80,
  masterVolume = 0.8,
  muted = false,
  held = new Set(),
  tHeld = false,
  recording = null,
  recordStarted = 0,
  libraryTotal = 0,
  libraryRequest = 0,
  libraryAbort = null,
  searchTimer = null,
  activeMove = null,
  moveSerial = 0,
  pads = null,
  currentMidiBindings = [],
  crateMode = "albums",
  crateAlbum = null;
const decks = [0, 1].map((index) => ({
  index,
  track: null,
  position: 0,
  duration: 0,
  bpm: 120,
  grid: 0,
  pitch: 0,
  bend: 1,
  playing: false,
  reverse: false,
  slip: false,
  dub: false,
  cues: [null, null, null, null],
  cue: 0,
  scratchSlot: 0,
  scratchSpans: [null, null, null, null],
  scratchSettings: [null, null, null, null],
  marked: false,
  eraseCue: false,
  waveView: null,
  loop: null,
  peaks: null,
  nodes: null,
  serial: 0,
  abort: null,
  taps: [],
  grabbed: false,
}));
function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem("mercury.mix.prefs.v1") || "{}");
    return {
      hand: p.hand === "right" ? "right" : "left",
      curve: p.curve === "cut" ? "cut" : "smooth",
      release: ["cut", "return-a", "return-b"].includes(p.release)
        ? p.release
        : "latch",
      hamster: !!p.hamster,
      theme: p.theme === "paper" ? "paper" : "night",
      keyboard: p.keyboard === "fader" ? "fader" : "moves",
      padLayout: p.padLayout === "grid" ? "grid" : "keyboard",
      scratchRelease: p.scratchRelease === "play" ? "play" : "finish",
      pace: Number.isFinite(p.pace) ? D.clamp(p.pace, 0.5, 1.5) : 1,
      feel: Number.isFinite(p.feel)
        ? D.clamp(p.feel, 0, MercuryMoves.MAX_FEEL)
        : 0.03,
    };
  } catch {
    return { ...defaults };
  }
}
function persist() {
  try {
    localStorage.setItem("mercury.mix.prefs.v1", JSON.stringify(prefs));
  } catch {
    /* Private browsing can disable persistence; the instrument still works. */
  }
}
function status(message, error = false) {
  $("status").textContent = message;
  $("status").title = message;
  $("status").classList.toggle("error", error);
}
function safeText(value, fallback = "") {
  return typeof value === "string" ? value.slice(0, 500) : fallback;
}
function setValue(el, value) {
  if (el.textContent !== String(value)) el.textContent = String(value);
}
const audio = {
  ctx: null,
  ready: null,
  master: null,
  monitor: null,
  analyzer: null,
  stream: null,
  async ensure() {
    if (!this.ready)
      this.ready = this.init().catch(async (error) => {
        await this.ctx?.close().catch(() => {});
        this.ctx = null;
        decks.forEach((d) => (d.nodes = null));
        this.ready = null;
        throw error;
      });
    await this.ready;
    if (this.ctx.state !== "running") await this.ctx.resume();
    $("audio").classList.toggle("active", this.ctx.state === "running");
    $("audio").textContent =
      this.ctx.state === "running" ? "Audio enabled" : "Resume audio";
    if (this.ctx.state !== "running")
      throw new Error("Tap Enable audio to resume sound on this device.");
    return this.ctx;
  },
  async init() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context || !window.isSecureContext)
      throw new Error(
        "Open Mercury Mix using your trusted Fabric HTTPS address, or localhost, to enable audio.",
      );
    const ctx = new Context({ latencyHint: "interactive" });
    this.ctx = ctx;
    if (!ctx.audioWorklet) {
      await ctx.close();
      throw new Error(
        "This browser does not support the audio engine. Try a current Safari, Chrome or Firefox.",
      );
    }
    await ctx.audioWorklet.addModule(assetURL("mercury-mix-worklet.js"));
    this.master = ctx.createGain();
    this.master.gain.value = masterVolume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 3;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.monitor = ctx.createGain();
    this.monitor.gain.value = muted ? 0 : 1;
    this.analyzer = ctx.createAnalyser();
    this.analyzer.fftSize = 512;
    this.stream = ctx.createMediaStreamDestination();
    this.master.connect(limiter);
    limiter.connect(this.monitor);
    this.monitor.connect(ctx.destination);
    limiter.connect(this.analyzer);
    limiter.connect(this.stream);
    this.headphones = new MercuryMonitor(ctx, limiter, this.monitor);
    const impulse = D.reverbImpulse(ctx.sampleRate);
    this.impulse = ctx.createBuffer(2, impulse[0].length, ctx.sampleRate);
    impulse.forEach((channel, i) => this.impulse.copyToChannel(channel, i));
    this.effects = new MercuryEffects.SharedEffects(
      ctx,
      this.master,
      this.impulse,
    );
    this.effects.set(effectsState);
    for (const deck of decks) this.deck(deck);
    this.headphones.route($("cue-route").value, muted);
    updateHeadphones();
    ctx.onstatechange = () => {
      const running = ctx.state === "running";
      $("audio").classList.toggle("active", running);
      $("audio").textContent = running ? "Audio enabled" : "Resume audio";
    };
  },
  deck(deck) {
    const ctx = this.ctx,
      source = new AudioWorkletNode(ctx, "mercury-deck", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
    const low = ctx.createBiquadFilter(),
      mid = ctx.createBiquadFilter(),
      high = ctx.createBiquadFilter(),
      lp = ctx.createBiquadFilter(),
      hp = ctx.createBiquadFilter();
    low.type = "lowshelf";
    low.frequency.value = 250;
    mid.type = "peaking";
    mid.frequency.value = 1000;
    mid.Q.value = 0.8;
    high.type = "highshelf";
    high.frequency.value = 4000;
    lp.type = "lowpass";
    lp.frequency.value = 20000;
    hp.type = "highpass";
    hp.frequency.value = 20;
    const delay = ctx.createDelay(2),
      feedback = ctx.createGain(),
      feedbackFilter = ctx.createBiquadFilter(),
      reverb = ctx.createConvolver(),
      reverbWet = ctx.createGain(),
      wet = ctx.createGain(),
      sum = ctx.createGain(),
      gain = ctx.createGain(),
      meter = ctx.createAnalyser();
    feedback.gain.value = 0.35;
    feedbackFilter.type = "lowpass";
    feedbackFilter.frequency.value = 2400;
    reverb.buffer = this.impulse;
    reverbWet.gain.value = 0;
    wet.gain.value = 0;
    delay.delayTime.value = 0.25;
    meter.fftSize = 256;
    source.connect(low);
    low.connect(mid);
    mid.connect(high);
    high.connect(lp);
    lp.connect(hp);
    hp.connect(sum);
    hp.connect(delay);
    delay.connect(feedback);
    feedback.connect(feedbackFilter);
    feedbackFilter.connect(delay);
    hp.connect(reverb);
    reverb.connect(reverbWet);
    reverbWet.connect(sum);
    delay.connect(wet);
    wet.connect(sum);
    sum.connect(gain);
    sum.connect(this.headphones.inputs[deck.index]);
    gain.connect(meter);
    meter.connect(this.master);
    this.effects.add(deck.index ? "deck-b" : "deck-a", gain);
    deck.nodes = {
      source,
      sum,
      low,
      mid,
      high,
      lp,
      hp,
      delay,
      feedback,
      reverb,
      reverbWet,
      wet,
      gain,
      meter,
      meterData: new Float32Array(256),
    };
    source.port.onmessage = ({ data }) => {
      if (data.type === "capture-complete") pads?.receive(deck, data);
      if (data.type === "gesture-start" && activeMove?.token === data.token) {
        deck.performing = true;
        updateGain();
      }
      if (data.type === "gesture-end" && activeMove?.token === data.token) {
        if (data.resumed) {
          deck.playing = true;
          deck.pitch = 0;
          deck.bend = 1;
          deck.reverse = false;
          deck.ui
            .querySelector(".reverse")
            .setAttribute("aria-pressed", "false");
          applyRate(deck);
        }
        activeMove = null;
        deck.performing = false;
        updateGain();
        renderMoves();
        $("move-status").textContent = data.resumed
          ? "Released into forward playback at 1×."
          : "Phrase finished. Fader restored; ready for your next move.";
      }
      if (data.type === "position") {
        deck.position = data.seconds;
        if (data.ended) deck.playing = false;
      }
    };
    updateGain();
    applyFX(deck);
  },
  send(deck, type, value = {}) {
    deck.nodes?.source.port.postMessage({ type, ...value });
  },
  smooth(param, value) {
    if (param && this.ctx)
      param.setTargetAtTime(value, this.ctx.currentTime, 0.008);
  },
};
function selectDeck(index) {
  if (index !== selected) {
    stopMove();
    decks[selected].eraseCue = false;
    renderCues(decks[selected]);
  }
  selected = index;
  restoreScratchSettings(decks[index]);
  renderScratchMarks();
  $("move-target").textContent =
    "Target: deck " +
    (index ? "B" : "A") +
    " · " +
    (decks[index].track?.title || "load a record");
  for (const deck of decks) {
    deck.ui.classList.toggle("selected", deck.index === selected);
    deck.ui
      .querySelector(".deck-select")
      .setAttribute("aria-pressed", String(deck.index === selected));
  }
  document
    .querySelectorAll("[data-select]")
    .forEach((b) =>
      b.classList.toggle("active", Number(b.dataset.select) === index),
    );
}
function updateGain() {
  const gains = D.fader(crossfade, prefs.curve, prefs.hamster);
  decks.forEach((deck, i) => {
    audio.smooth(
      deck.nodes?.gain.gain,
      (deck.performing && !activeMove?.manualFader ? 1 : gains[i]) *
        Number(deck.ui?.querySelector(".volume").value || 1),
    );
  });
  $("crossfader").value = crossfade;
  setValue($("gain-a"), Math.round(gains[0] * 100) + "%");
  setValue($("gain-b"), Math.round(gains[1] * 100) + "%");
}
function renderPadLayout() {
  const grid = prefs.padLayout === "grid";
  $("move-pads").classList.toggle("pad-grid", grid);
  $("sample-pads").classList.toggle("pad-grid", grid);
  $("pad-layout").setAttribute("aria-pressed", String(grid));
}
function renderMidiHints() {
  document.querySelectorAll("[data-move],[data-sample]").forEach((button) => {
    button.querySelector(".midi-hint")?.remove();
    const action =
      button.dataset.sample !== undefined
        ? "sample:" + button.dataset.sample
        : "scratch:" + MercuryMoves.byId(button.dataset.move)?.key;
    const bindings = currentMidiBindings.filter((row) => row.action === action);
    if (!bindings.length) return;
    const hint = document.createElement("span");
    hint.className = "midi-hint";
    hint.textContent = bindings
      .map(
        (binding) =>
          binding.label ||
          "Ch " + (binding.channel + 1) + " · " + binding.number,
      )
      .join(" / ");
    hint.title = hint.textContent;
    button.append(hint);
  });
}
function applyPrefs() {
  renderPadLayout();
  if (!held.size) {
    const resting = D.releasePosition(prefs.release, selected, prefs.hamster);
    if (resting !== null) crossfade = resting;
  }
  for (const key of ["hand", "curve", "release"]) $(key).value = prefs[key];
  $("keyboard-mode").value = prefs.keyboard;
  $("move-pace").value = prefs.pace;
  $("move-release").value = prefs.scratchRelease;
  $("move-feel").value = prefs.feel;
  $("move-feel-value").textContent = Math.round(prefs.feel * 100) + "%";
  updatePaceLabel();
  $("move-pads").classList.toggle("keys-off", prefs.keyboard !== "moves");
  $("hamster").checked = prefs.hamster;
  document.body.dataset.theme = prefs.theme;
  $("key-hint").textContent =
    prefs.hand === "left" ? "Z · X · C · V" : "M · , · . · /";
  $("theme").textContent =
    prefs.theme === "paper"
      ? "Switch to night finish"
      : "Switch to paper finish";
  updateGain();
}
function rate(deck) {
  return (1 + deck.pitch / 100) * deck.bend;
}
function applyRate(deck) {
  audio.send(deck, "rate", { value: rate(deck) });
  audio.smooth(
    deck.nodes?.delay.delayTime,
    Math.min(1.5, 30 / (deck.bpm * rate(deck))),
  );
  deck.ui.querySelector(".pitch").value = deck.pitch;
  setValue(
    deck.ui.querySelector(".pitch-value"),
    (deck.pitch >= 0 ? "+" : "") + deck.pitch.toFixed(1) + "%",
  );
}
function applyFX(deck) {
  if (!deck.nodes) return;
  const q = (s) => deck.ui.querySelector(s),
    nodes = deck.nodes;
  for (const band of ["low", "mid", "high"])
    audio.smooth(nodes[band].gain, Number(q(".eq-" + band).value));
  const f = Number(q(".filter").value);
  audio.smooth(nodes.lp.frequency, f < 0 ? 20000 * Math.pow(0.012, -f) : 20000);
  audio.smooth(nodes.hp.frequency, f > 0 ? 20 * Math.pow(450, f) : 20);
  audio.smooth(
    nodes.wet.gain,
    Math.max(Number(q(".echo").value), deck.dub ? 0.45 : 0),
  );
  audio.smooth(nodes.feedback.gain, deck.dub ? 0.68 : 0.35);
  audio.smooth(nodes.reverbWet.gain, deck.dub ? 0.28 : 0);
  applyRate(deck);
  updateGain();
}
async function play(deck) {
  if (!deck.track) {
    status("Load a record or choose Demo set first.");
    return;
  }
  await audio.ensure();
  selectDeck(deck.index);
  deck.playing = !deck.playing;
  audio.send(deck, "play", { value: deck.playing });
}
function seek(deck, seconds) {
  if (!deck.track) return;
  deck.position = D.clamp(seconds, 0, Math.max(0, deck.duration - 0.001));
  audio.send(deck, "seek", { seconds: deck.position });
}
function cue(deck) {
  selectDeck(deck.index);
  if (!deck.track) return;
  deck.playing = false;
  audio.send(deck, "play", { value: false });
  seek(deck, deck.cue);
}
function reverse(deck) {
  deck.reverse = !deck.reverse;
  if (deck.reverse && deck.position < 0.02) seek(deck, deck.duration - 0.02);
  audio.send(deck, "reverse", { value: deck.reverse });
  deck.ui
    .querySelector(".reverse")
    .setAttribute("aria-pressed", String(deck.reverse));
}
function slip(deck) {
  deck.slip = !deck.slip;
  audio.send(deck, "slip", { value: deck.slip });
  deck.ui
    .querySelector(".slip")
    .setAttribute("aria-pressed", String(deck.slip));
}
function dub(deck) {
  deck.dub = !deck.dub;
  deck.ui.querySelector(".dub").setAttribute("aria-pressed", String(deck.dub));
  applyFX(deck);
  status(
    "Deck " +
      (deck.index ? "B" : "A") +
      (deck.dub ? ": dub echo and reverb on." : ": dub space off."),
  );
}
function cycleSoundLength() {
  const select = $("move-span");
  select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
  select.onchange();
  status("Sound length: " + select.selectedOptions[0].textContent);
}
function cycleScratchRelease() {
  prefs.scratchRelease = prefs.scratchRelease === "play" ? "finish" : "play";
  $("move-release").value = prefs.scratchRelease;
  rememberScratchSettings();
  persist();
  status(
    prefs.scratchRelease === "play"
      ? "Scratch release: play forward at 1×."
      : "Scratch release: finish the phrase.",
  );
}
function bend(deck, value) {
  deck.bend = value;
  applyRate(deck);
}
function sync(deck) {
  const other = decks[1 - deck.index];
  if (!deck.track || !other.track) {
    status("Load both decks to match tempo.");
    return;
  }
  const percentage = ((other.bpm * rate(other)) / deck.bpm - 1) * 100;
  if (Math.abs(percentage) > 25) {
    status(
      "These tempos are outside the ±25% vinyl range. Check or tap the BPM first.",
      true,
    );
    return;
  }
  deck.pitch = percentage;
  applyRate(deck);
  const beat = 60 / deck.bpm,
    phase = D.wrap((other.position - other.grid) / (60 / other.bpm), 0, 1),
    nearest = Math.round((deck.position - deck.grid) / beat);
  seek(deck, deck.grid + (nearest + phase) * beat);
  status(
    "Deck " +
      (deck.index ? "B" : "A") +
      " matched to " +
      (other.bpm * rate(other)).toFixed(1) +
      " BPM. Vinyl speed changes pitch.",
  );
}
function loop(deck, beats) {
  if (!deck.track) return;
  const step = 60 / deck.bpm,
    start = Math.max(
      0,
      deck.grid + Math.floor((deck.position - deck.grid) / step) * step,
    ),
    end = Math.min(deck.duration, start + step * beats);
  if (end - start < 0.02) return;
  deck.loop = { start, end, beats };
  audio.send(deck, "loop", { value: true, start, end });
  deck.ui
    .querySelectorAll("[data-loop]")
    .forEach((b) =>
      b.classList.toggle("active", Number(b.dataset.loop) === beats),
    );
}
function exitLoop(deck) {
  deck.loop = null;
  audio.send(deck, "loop", { value: false });
  deck.ui
    .querySelectorAll("[data-loop]")
    .forEach((b) => b.classList.remove("active"));
}
function grab(deck, on) {
  if (on) stopMove();
  if (!deck.track) return;
  selectDeck(deck.index);
  deck.grabbed = on;
  deck.ui.querySelector(".platter").classList.toggle("grabbed", on);
  audio.send(deck, "scratch", { active: on });
}
function move(deck, seconds) {
  if (deck.track) audio.send(deck, "move", { seconds });
}
function tap(deck) {
  const now = performance.now();
  if (now - (deck.taps.at(-1) || 0) > 2000) deck.taps = [];
  deck.taps.push(now);
  deck.taps = deck.taps.slice(-7);
  if (deck.taps.length > 2) {
    deck.bpm = D.clamp(
      60000 / ((now - deck.taps[0]) / (deck.taps.length - 1)),
      40,
      240,
    );
    deck.ui.querySelector(".bpm").value = deck.bpm.toFixed(1);
    deck.ui.querySelector(".grid-status").textContent =
      "TAPPED TEMPO · SET BEAT 1";
    applyRate(deck);
  }
}
function preciseTime(seconds) {
  return (
    D.time(seconds) +
    "." +
    String(Math.floor((seconds % 1) * 1000)).padStart(3, "0")
  );
}
function rememberScratchSettings(deck = decks[selected]) {
  if (!deck.marked || deck.cues[deck.scratchSlot] === null) return;
  deck.scratchSettings ??= [null, null, null, null];
  deck.scratchSettings[deck.scratchSlot] = MercurySession.scratchSettings({
    release: prefs.scratchRelease,
    pace: Number($("move-pace").value),
    feel: prefs.feel,
  });
}
function restoreSoundLength(deck) {
  setSoundLength(deck.scratchSpans[deck.scratchSlot]);
}
function restoreScratchSettings(deck) {
  restoreSoundLength(deck);
  // Legacy marks have no performance snapshot: keep their existing controls.
  const value = MercurySession.scratchSettings(
    deck.scratchSettings?.[deck.scratchSlot],
  );
  if (!value) return;
  prefs.scratchRelease = value.release;
  prefs.pace = value.pace;
  prefs.feel = value.feel;
  $("move-release").value = value.release;
  $("move-pace").value = value.pace;
  $("move-feel").value = value.feel;
  $("move-feel-value").textContent = Math.round(value.feel * 100) + "%";
  updatePaceLabel();
}
function setSoundLength(span) {
  if (!Number.isFinite(span)) return;
  const select = $("move-span");
  if (![...select.options].some((o) => Number(o.value) === span)) {
    select.querySelector("[data-mark-length]")?.remove();
    const o = document.createElement("option");
    o.dataset.markLength = "true";
    o.value = span;
    o.textContent = "Marked · " + span.toFixed(2) + "s";
    select.append(o);
  }
  select.value = [...select.options].find(
    (option) => Number(option.value) === span,
  ).value;
}
function renderScratchMarks() {
  const deck = decks[selected];
  if (document.activeElement !== $("record-note"))
    $("record-note").value = deck.recordNote || "";
  $("save-record-marks").disabled = !deck.track;
  $("reset-record-marks").disabled = !deck.track;
  $("erase-cue").setAttribute("aria-pressed", String(deck.eraseCue));
  document.querySelectorAll("[data-scratch-mark]").forEach((button) => {
    const i = Number(button.dataset.scratchMark),
      cue = deck.cues[i];
    button.classList.toggle("filled", cue !== null);
    button.setAttribute("aria-pressed", String(i === deck.scratchSlot));
    button.setAttribute(
      "aria-label",
      "Scratch mark " +
        (i + 1) +
        (cue === null ? " empty; save here" : " at " + preciseTime(cue)),
    );
    button.title = deck.eraseCue
      ? "Clear scratch mark " + (i + 1)
      : cue === null
        ? "Save current position here"
        : "Select this sound · Shift-click to clear";
  });
  const window = D.soundWindow(
    deck.cue,
    Number($("move-span").value),
    deck.duration,
  );
  setValue(
    $("sound-window"),
    deck.track && deck.marked
      ? "Mark " +
          (deck.scratchSlot + 1) +
          " · " +
          preciseTime(window.start) +
          " – " +
          preciseTime(window.end)
      : "Mark a sound here, or choose one of four saved spots.",
  );
}
function markSound(deck, seconds) {
  if (!deck.track) return;
  if (activeMove?.deck === deck) stopMove();
  deck.cue = D.clamp(seconds, 0, Math.max(0, deck.duration - 0.01));
  deck.marked = true;
  deck.cues[deck.scratchSlot] = deck.cue;
  deck.scratchSpans[deck.scratchSlot] = Number($("move-span").value);
  rememberScratchSettings(deck);
  renderCues(deck);
  renderScratchMarks();
  draw(deck);
}
function toggleCueErase(deck) {
  if (!deck.track) return status("Load a track before editing its cues.");
  deck.eraseCue = !deck.eraseCue;
  renderCues(deck);
  renderScratchMarks();
  status(
    deck.eraseCue
      ? "Deck " +
          (deck.index ? "B" : "A") +
          ": tap one hot cue or scratch mark to erase it. Tap Erase cue again to cancel."
      : "Cue erase cancelled.",
  );
}
function scratchMark(deck, index, clear = false) {
  if (!deck.track) return;
  clear = clear || deck.eraseCue;
  if (activeMove?.deck === deck) stopMove();
  if (clear) {
    deck.eraseCue = false;
    deck.cues[index] = null;
    deck.scratchSpans[index] = null;
    if (deck.scratchSettings) deck.scratchSettings[index] = null;
    if (index === deck.scratchSlot) {
      deck.marked = false;
      deck.cue = deck.position;
    }
    status(
      "Cleared cue " +
        (index + 1) +
        " on deck " +
        (deck.index ? "B" : "A") +
        ". Other cues kept.",
    );
  } else {
    deck.scratchSlot = index;
    if (deck.cues[index] === null) markSound(deck, deck.position);
    else {
      deck.cue = deck.cues[index];
      deck.marked = true;
      restoreScratchSettings(deck);
    }
  }
  renderCues(deck);
  renderScratchMarks();
  draw(deck);
}
function hotcue(deck, index, clear = false) {
  selectDeck(deck.index);
  if (!deck.track) return;
  clear = clear || deck.eraseCue;
  const saved = deck.cues[index] !== null;
  scratchMark(deck, index, clear);
  if (!clear && saved) {
    seek(deck, deck.cues[index]);
    deck.playing = true;
    audio
      .ensure()
      .then(() => audio.send(deck, "play", { value: true }))
      .catch(fail);
  }
}
function renderCues(deck) {
  deck.ui
    .querySelector(".erase-cue")
    .setAttribute("aria-pressed", String(deck.eraseCue));
  deck.ui.querySelectorAll("[data-cue]").forEach((b) => {
    const point = deck.cues[Number(b.dataset.cue)];
    b.classList.toggle("filled", point !== null);
    b.classList.toggle(
      "active",
      deck.marked && Number(b.dataset.cue) === deck.scratchSlot,
    );
    b.setAttribute(
      "aria-pressed",
      String(deck.marked && Number(b.dataset.cue) === deck.scratchSlot),
    );
    b.title = deck.eraseCue
      ? "Clear hot cue " + (Number(b.dataset.cue) + 1)
      : point === null
        ? "Set hot cue at current position"
        : "Jump to " + preciseTime(point) + " · Shift-click to clear";
  });
}
function fail(error) {
  status(error?.message || String(error), true);
}
function stopDeck(deck) {
  if (activeMove?.deck === deck) stopMove();
  deck.playing = false;
  deck.grabbed = false;
  deck.position = 0;
  deck.track = null;
  deck.peaks = null;
  deck.duration = 0;
  deck.cue = 0;
  deck.recordNote = "";
  deck.sourceFile = null;
  deck.grid = 0;
  deck.pitch = 0;
  deck.cues = [null, null, null, null];
  deck.scratchSlot = 0;
  deck.scratchSpans = [null, null, null, null];
  deck.scratchSettings = [null, null, null, null];
  deck.marked = false;
  deck.eraseCue = false;
  deck.loop = null;
  audio.send(deck, "clear");
  deck.ui.querySelector(".platter").classList.remove("grabbed");
  renderCues(deck);
  exitLoop(deck);
}
function metadata(deck) {
  if (deck.index === selected) renderScratchMarks();
  if (deck.index === selected)
    $("move-target").textContent =
      "Target: deck " +
      (selected ? "B" : "A") +
      " · " +
      (deck.track?.title || "load a record");
  const q = (s) => deck.ui.querySelector(s),
    track = deck.track;
  q(".track-title").textContent = track?.title || "Find your next record.";
  q(".track-artist").textContent =
    track?.artist ||
    (STANDALONE
      ? "Local files · original demos"
      : "Fabric library · local files · original demos");
  q(".source").textContent = track
    ? track.kind === "demo"
      ? "MERCURY ORIGINAL"
      : track.kind === "local"
        ? "ON THIS DEVICE"
        : "FABRIC / " + track.node
    : "EMPTY DECK";
  q(".bpm").value = deck.bpm.toFixed(1);
  q(".duration").textContent = track ? D.time(deck.duration) : "—";
  q(".grid-status").textContent = track
    ? track.kind === "demo"
      ? "ORIGINAL LOOP · SET GRID"
      : "ESTIMATED BPM · ADJUST / TAP"
    : "BEAT GRID · READY WHEN YOU ARE";
  const img = q(".record-cover");
  img.hidden = true;
  img.removeAttribute("src");
  if (track?.cover_url) {
    img.onload = () => {
      img.hidden = false;
    };
    img.onerror = () => {
      img.hidden = true;
    };
    img.src = track.cover_url;
  }
  q(".label-title").textContent =
    track?.kind === "demo" ? track.title.toUpperCase() : "MERCURY SESSIONS";
}
async function boundedFetch(url, signal) {
  let response;
  try {
    response = await fetch(url, { signal, credentials: "same-origin" });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(
      "The browser could not reach the music host. Check the host connection, then retry this track.",
    );
  }
  if (!response.ok)
    throw new Error(
      response.status === 425
        ? "The Fabric is preparing this audio. Try loading it again shortly."
        : response.status === 404
          ? "The source file or drive is unavailable. Refresh the crate and choose an available copy, or reconnect the source drive."
          : response.status === 401 || response.status === 403
            ? "Music access was refused. Reconnect this browser to the Fabric and check its media permissions."
            : "Could not load this track (HTTP " + response.status + ").",
    );
  if (Number(response.headers.get("content-length") || 0) > MAX_FILE_BYTES)
    throw new Error("Choose an audio file smaller than 48 MB.");
  const reader = response.body?.getReader();
  if (!reader) {
    const blob = await response.blob();
    if (blob.size > MAX_FILE_BYTES)
      throw new Error("Choose an audio file smaller than 48 MB.");
    return blob;
  }
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FILE_BYTES) {
        await reader.cancel();
        throw new Error("Choose an audio file smaller than 48 MB.");
      }
      chunks.push(value);
    }
    return new Blob(chunks, {
      type: response.headers.get("content-type") || "audio/mpeg",
    });
  } catch (error) {
    if (error.name === "TypeError")
      throw new Error(
        "The audio transfer was interrupted before the track finished downloading. Check the music host connection and retry.",
      );
    throw error;
  } finally {
    reader.releaseLock();
  }
}
async function durationOf(blob) {
  const url = URL.createObjectURL(blob),
    element = new Audio();
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error("Could not read this audio format. Try MP3, M4A or WAV."),
          ),
        10000,
      );
      element.preload = "metadata";
      // MediaRecorder WebM has no duration header. Seeking a local Blob to its
      // end makes the browser discover that duration without decoding unbounded PCM.
      element.onloadedmetadata = () => {
        if (Number.isFinite(element.duration)) {
          clearTimeout(timer);
          resolve(element.duration);
        } else {
          element.ontimeupdate = element.ondurationchange = () => {
            if (Number.isFinite(element.duration)) {
              clearTimeout(timer);
              resolve(element.duration);
            }
          };
          element.currentTime = 1e10;
        }
      };
      element.onerror = () => {
        clearTimeout(timer);
        reject(
          new Error(
            "This browser cannot read the audio file. Try MP3, M4A or WAV.",
          ),
        );
      };
      element.src = url;
    });
  } finally {
    element.removeAttribute("src");
    element.load();
    URL.revokeObjectURL(url);
  }
}
function resample(buffer) {
  if (buffer.sampleRate === SOURCE_RATE) {
    if (buffer.length * 2 > 32e6)
      throw new Error("This track is too long to buffer on this device.");
    return {
      left: buffer.getChannelData(0).slice(),
      right: buffer
        .getChannelData(Math.min(1, buffer.numberOfChannels - 1))
        .slice(),
      rate: SOURCE_RATE,
      duration: buffer.duration,
    };
  }
  const length = Math.ceil(buffer.duration * SOURCE_RATE);
  if (length * 2 > 32e6)
    throw new Error(
      "This track is too long to buffer on this device. Choose a shorter recording.",
    );
  const left = new Float32Array(length),
    right = new Float32Array(length),
    a = buffer.getChannelData(0),
    b = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1)),
    ratio = buffer.sampleRate / SOURCE_RATE;
  for (let i = 0; i < length; i++) {
    const exact = i * ratio,
      at = Math.min(a.length - 1, Math.floor(exact)),
      next = Math.min(a.length - 1, at + 1),
      fraction = exact - at;
    left[i] = a[at] + (a[next] - a[at]) * fraction;
    right[i] = b[at] + (b[next] - b[at]) * fraction;
  }
  return { left, right, rate: SOURCE_RATE, duration: buffer.duration };
}
async function load(deck, track, file = null) {
  if (file && track.kind === "local") {
    const row = track.localKey && records.files.get(track.localKey);
    const record = row || (await records.add(file));
    track = {
      ...localTrack(file),
      ...record,
      kind: "local",
      annotationKey: track.annotationKey || record.annotationKey,
    };
    delete track.file;
    renderLocalCrate();
  }
  crateAudition.stop();
  const serial = ++deck.serial;
  deck.abort?.abort();
  const controller = new AbortController();
  deck.abort = controller;
  const timer = setTimeout(() => controller.abort(), 90000);
  deck.ui.classList.add("loading");
  status(
    "Loading " + track.title + " into deck " + (deck.index ? "B" : "A") + "…",
  );
  try {
    await audio.ensure();
    if (serial !== deck.serial) return;
    stopDeck(deck);
    let pcm,
      sourceFile = file;
    if (track.kind === "demo") pcm = D.demo(track.demo);
    else {
      if (file && file.size > MAX_FILE_BYTES)
        throw new Error("Choose an audio file smaller than 48 MB.");
      const blob =
        file || (await boundedFetch(track.audio_url, controller.signal));
      sourceFile = blob;
      if (serial !== deck.serial) return;
      status("Reading audio for " + track.title + "…");
      const duration = await durationOf(blob);
      if (serial !== deck.serial) return;
      if (!Number.isFinite(duration) || duration > MAX_TRACK_SECONDS)
        throw new Error(
          "For live mixing, choose a track under eight minutes. Long recordings remain available in the regular player.",
        );
      const Decoder =
        window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const decoder = Decoder ? new Decoder(2, 1, SOURCE_RATE) : audio.ctx;
      let buffer;
      try {
        buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
      } catch {
        throw new Error(
          "This browser could not decode the audio for " +
            track.title +
            ". Try another copy or an MP3, M4A or WAV file.",
        );
      }
      if (serial !== deck.serial) return;
      pcm = resample(buffer);
    }
    if (serial !== deck.serial) return false;
    const estimate =
      track.kind === "demo"
        ? { bpm: pcm.bpm, offset: 0 }
        : D.analyze(pcm.left, pcm.rate);
    deck.track = track;
    deck.sourceFile = sourceFile;
    deck.duration = pcm.duration;
    deck.bpm = estimate.bpm;
    deck.grid = estimate.offset;
    deck.pitch = 0;
    deck.reverse = false;
    deck.slip = false;
    deck.peaks = D.peaks(pcm.left, pcm.right);
    // Transfer ownership so the real-time deck is the only retained PCM copy.
    deck.nodes.source.port.postMessage(
      { type: "load", left: pcm.left, right: pcm.right, rate: pcm.rate },
      [pcm.left.buffer, pcm.right.buffer],
    );
    deck.ui.querySelector(".reverse").setAttribute("aria-pressed", "false");
    deck.ui.querySelector(".slip").setAttribute("aria-pressed", "false");
    metadata(deck);
    applyRate(deck);
    renderCues(deck);
    await records.ready;
    if (serial !== deck.serial) return false;
    applyRecordMarks(
      deck,
      records.defaults.get(MercurySession.recordKey(track)) ||
        (track.kind === "starter" ? starterMarks(track.starter) : {}),
    );
    const pending = pendingLocalDecks.get(deck.index);
    if (
      pending &&
      (pending.track?.localKey
        ? pending.track.localKey === track.localKey
        : pending.track?.localName === track.localName)
    ) {
      applyDeckState(deck, pending);
      pendingLocalDecks.delete(deck.index);
    }
    if (track.kind === "demo") loop(deck, 16);
    status(
      track.title +
        " is ready on deck " +
        (deck.index ? "B" : "A") +
        ". " +
        (track.kind === "demo"
          ? "Original demo loop."
          : "BPM is estimated; tap or edit it to refine the grid."),
    );
    return true;
  } catch (error) {
    if (serial === deck.serial) {
      metadata(deck);
      if (error.name === "AbortError")
        status("Loading stopped. Choose the track again to retry.", true);
      else fail(error);
    }
    return false;
  } finally {
    clearTimeout(timer);
    if (serial === deck.serial) deck.ui.classList.remove("loading");
  }
}
function localTrack(file) {
  return {
    kind: "local",
    title: file.name.replace(/\.[^.]+$/, ""),
    artist: "Local audio · not uploaded",
    localName: file.name,
  };
}
function libraryTrack(row) {
  return {
    ...row,
    kind: "fabric",
    audio_url:
      "/api/media/browser?" +
      new URLSearchParams({ node: row.node, id: row.id }),
    cover_url:
      "/api/mix/cover?" + new URLSearchParams({ node: row.node, id: row.id }),
  };
}
async function demoSet() {
  await audio.ensure();
  await Promise.all(
    decks.map((deck, i) =>
      load(deck, {
        kind: "demo",
        demo: i,
        title: i ? "Glass Transit" : "Neon Relay",
        artist: "Mercury sessions · original demo",
      }),
    ),
  );
  status(
    "Demo set ready. Play both decks, sync, then roll the fader. These loops were made for Mercury Mix.",
  );
}
function draw(deck) {
  const color = getComputedStyle(deck.ui).getPropertyValue("--accent").trim(),
    muted = getComputedStyle(document.body).getPropertyValue("--line").trim();
  for (const [selector, overview] of [
    [".overview", true],
    [".waveform", false],
  ]) {
    const canvas = deck.ui.querySelector(selector),
      rect = canvas.getBoundingClientRect(),
      scale = Math.min(devicePixelRatio || 1, 2),
      w = Math.round(rect.width * scale),
      h = Math.round(rect.height * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (!w || !h) continue;
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, w, h);
    c.strokeStyle = muted;
    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w, h / 2);
    c.stroke();
    if (!deck.peaks) continue;
    const span = overview
        ? deck.duration
        : Math.min(deck.duration, (8 * 60) / deck.bpm),
      start = overview ? 0 : (deck.waveView?.start ?? deck.position - span / 2);
    const step = 60 / deck.bpm;
    if (!overview) {
      for (
        let beat = Math.ceil((start - deck.grid) / step);
        beat * step + deck.grid < start + span;
        beat++
      ) {
        const x = ((beat * step + deck.grid - start) / span) * w;
        c.fillStyle = beat % 4 === 0 ? color : muted;
        c.globalAlpha = beat % 4 === 0 ? 0.35 : 0.3;
        c.fillRect(x, 0, scale, h);
      }
    }
    c.globalAlpha = overview ? 0.65 : 0.85;
    c.fillStyle = color;
    for (let x = 0; x < w; x += Math.max(1, scale * 2)) {
      const seconds = start + (x / w) * span;
      if (seconds < 0 || seconds >= deck.duration) continue;
      const peak =
        deck.peaks[
          Math.min(
            deck.peaks.length - 1,
            Math.floor((seconds / deck.duration) * deck.peaks.length),
          )
        ] || 0;
      c.fillRect(
        x,
        h / 2 - peak * h * 0.45,
        Math.max(1, scale),
        Math.max(1, peak * h * 0.9),
      );
    }
    c.globalAlpha = 1;
    if (deck.loop) {
      c.fillStyle = color;
      c.globalAlpha = 0.15;
      c.fillRect(
        ((deck.loop.start - start) / span) * w,
        0,
        ((deck.loop.end - deck.loop.start) / span) * w,
        h,
      );
      c.globalAlpha = 1;
    }
    if (deck.marked) {
      const window = D.soundWindow(
        deck.cue,
        deck.scratchSpans[deck.scratchSlot] ?? Number($("move-span").value),
        deck.duration,
      );
      const from = ((window.start - start) / span) * w,
        to = ((window.end - start) / span) * w;
      if (to >= 0 && from <= w) {
        c.fillStyle = color;
        c.globalAlpha = 0.23;
        c.fillRect(from, 0, Math.max(3 * scale, to - from), h);
        c.globalAlpha = 1;
        c.fillRect(from, 0, 2 * scale, h);
        c.font = 10 * scale + "px sans-serif";
        c.fillText(
          "S" + (deck.scratchSlot + 1),
          Math.max(2 * scale, from + 4 * scale),
          12 * scale,
        );
      }
    }
    c.fillStyle = getComputedStyle(document.body)
      .getPropertyValue("--ink")
      .trim();
    const x = ((deck.position - start) / span) * w;
    c.fillRect(x, 0, 2 * scale, h);
    if (overview)
      for (const cue of deck.cues) {
        if (cue === null) continue;
        c.fillStyle = color;
        c.fillRect((cue / deck.duration) * w, 0, 2 * scale, h * 0.3);
      }
  }
}
let frame = 0,
  lastDraw = 0;
const masterData = new Float32Array(512);
function animate(now) {
  frame = requestAnimationFrame(animate);
  if (document.hidden || now - lastDraw < 40) return;
  lastDraw = now;
  for (const deck of decks) {
    setValue(deck.ui.querySelector(".position"), D.time(deck.position));
    setValue(deck.ui.querySelector(".play"), deck.playing ? "Pause" : "Play");
    deck.ui.querySelector(".play").classList.toggle("active", deck.playing);
    const platter = deck.ui.querySelector(".platter");
    platter.setAttribute(
      "aria-valuetext",
      deck.track
        ? D.time(deck.position) + " of " + D.time(deck.duration)
        : "No track loaded",
    );
    deck.ui.querySelector(".vinyl").style.transform =
      "rotate(" + (deck.position / 1.8) * 360 + "deg)";
    const overview = deck.ui.querySelector(".overview");
    overview.setAttribute(
      "aria-valuenow",
      String(
        Math.round(deck.duration ? (deck.position / deck.duration) * 100 : 0),
      ),
    );
    const detail = deck.ui.querySelector(".waveform");
    detail.setAttribute(
      "aria-valuenow",
      String(
        Math.round(deck.duration ? (deck.position / deck.duration) * 100 : 0),
      ),
    );
    detail.setAttribute("aria-valuetext", preciseTime(deck.position));
    if (deck.nodes) {
      deck.nodes.meter.getFloatTimeDomainData(deck.nodes.meterData);
      let peak = 0;
      for (const v of deck.nodes.meterData) peak = Math.max(peak, Math.abs(v));
      deck.ui.querySelector(".channel-meter i").style.width =
        Math.min(100, peak * 100) + "%";
    }
    draw(deck);
  }
  if (audio.analyzer) {
    audio.analyzer.getFloatTimeDomainData(masterData);
    let sum = 0;
    for (const v of masterData) sum += v * v;
    const rms = Math.sqrt(sum / masterData.length),
      db = rms > 0.00001 ? Math.max(-90, 20 * Math.log10(rms)) : null;
    setValue($("master-db"), db === null ? "−∞" : db.toFixed(1));
    const canvas = $("master-meter"),
      c = canvas.getContext("2d"),
      w = canvas.width,
      h = canvas.height;
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 22; i++) {
      c.fillStyle = i < 16 ? "#69c8c0" : i < 20 ? "#d5ae70" : "#f58e7f";
      c.globalAlpha = db !== null && i < ((db + 60) / 60) * 22 ? 1 : 0.12;
      c.fillRect((i * w) / 22, 0, w / 22 - 3, h);
    }
    c.globalAlpha = 1;
  }
  if (recording) {
    const seconds = (performance.now() - recordStarted) / 1000;
    setValue($("record-time"), D.time(seconds));
    if (seconds > MAX_RECORD_SECONDS) stopRecord();
  }
}
function bindDeck(deck) {
  const ui = (deck.ui = $(deck.index ? "deck-b" : "deck-a"));
  ui.append($("deck-template").content.cloneNode(true));
  ui.querySelector(".deck-letter").textContent = deck.index ? "B" : "A";
  const q = (s) => ui.querySelector(s);
  q(".deck-select").onclick = () => selectDeck(deck.index);
  q(".load-deck").onclick = () => {
    selectDeck(deck.index);
    openCrate();
  };
  q(".play").onclick = () => play(deck).catch(fail);
  q(".cue").onclick = () => cue(deck);
  q(".sync").onclick = () => sync(deck);
  q(".reverse").onclick = () => reverse(deck);
  q(".slip").onclick = () => slip(deck);
  q(".dub").onclick = () => dub(deck);
  q(".pitch").oninput = (e) => {
    deck.pitch = Number(e.target.value);
    applyRate(deck);
  };
  q(".pitch-reset").onclick = () => {
    deck.pitch = 0;
    applyRate(deck);
  };
  q(".bpm").onchange = (e) => {
    deck.bpm = D.clamp(Number(e.target.value) || 120, 40, 240);
    e.target.value = deck.bpm.toFixed(1);
    applyRate(deck);
  };
  q(".tap").onclick = () => tap(deck);
  q(".beat-one").onclick = () => {
    deck.grid = deck.position;
    deck.cue = deck.position;
    q(".grid-status").textContent = "BEAT 1 SET AT " + D.time(deck.grid);
    status(
      "Beat grid and cue point set on deck " + (deck.index ? "B" : "A") + ".",
    );
  };
  ui.querySelectorAll("[data-cue]").forEach(
    (b) => (b.onclick = (e) => hotcue(deck, Number(b.dataset.cue), e.shiftKey)),
  );
  q(".clear-cues").onclick = () => {
    if (activeMove?.deck === deck) stopMove();
    deck.cues = [null, null, null, null];
    deck.scratchSpans = [null, null, null, null];
    deck.scratchSettings = [null, null, null, null];
    deck.marked = false;
    deck.eraseCue = false;
    renderCues(deck);
    renderScratchMarks();
  };
  q(".erase-cue").onclick = () => toggleCueErase(deck);
  ui.querySelectorAll("[data-loop]").forEach(
    (b) => (b.onclick = () => loop(deck, Number(b.dataset.loop))),
  );
  q(".loop-off").onclick = () => exitLoop(deck);
  for (const selector of [
    ".eq-low",
    ".eq-mid",
    ".eq-high",
    ".filter",
    ".echo",
    ".volume",
  ])
    q(selector).oninput = () => applyFX(deck);
  q(".fx-reset").onclick = () => {
    deck.dub = false;
    q(".dub").setAttribute("aria-pressed", "false");
    for (const s of [".eq-low", ".eq-mid", ".eq-high", ".filter", ".echo"])
      q(s).value = 0;
    applyFX(deck);
  };
  const platter = q(".platter");
  let pointer = null,
    lastAngle = 0;
  platter.onpointerdown = (e) => {
    if (!deck.track || e.button > 0) return;
    audio.ensure().catch(fail);
    e.preventDefault();
    pointer = e.pointerId;
    platter.setPointerCapture(pointer);
    const r = platter.getBoundingClientRect();
    lastAngle = Math.atan2(
      e.clientY - r.top - r.height / 2,
      e.clientX - r.left - r.width / 2,
    );
    grab(deck, true);
  };
  platter.onpointermove = (e) => {
    if (pointer !== e.pointerId) return;
    const r = platter.getBoundingClientRect(),
      angle = Math.atan2(
        e.clientY - r.top - r.height / 2,
        e.clientX - r.left - r.width / 2,
      );
    let delta = angle - lastAngle;
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    move(deck, (delta / (2 * Math.PI)) * 1.8);
    lastAngle = angle;
  };
  const release = () => {
    pointer = null;
    grab(deck, false);
  };
  platter.onpointerup = release;
  platter.onpointercancel = release;
  platter.onlostpointercapture = () => {
    if (pointer !== null) release();
  };
  let wheelTimer;
  platter.addEventListener(
    "wheel",
    (e) => {
      if (!deck.track) return;
      e.preventDefault();
      selectDeck(deck.index);
      if (tHeld) {
        grab(deck, true);
        move(deck, -e.deltaY * 0.0025);
      } else {
        bend(deck, e.deltaY > 0 ? 0.96 : 1.04);
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(() => bend(deck, 1), 160);
      }
    },
    { passive: false },
  );
  for (const [selector, full] of [
    [".overview", true],
    [".waveform", false],
  ]) {
    const canvas = q(selector);
    let drag = null;
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "slider");
    canvas.setAttribute(
      "aria-label",
      (full ? "Track overview" : "Track detail") +
        "; drag to seek, Shift-drag to mark sound",
    );
    canvas.setAttribute("aria-valuemin", "0");
    canvas.setAttribute("aria-valuemax", "100");
    const position = (event) => {
      const r = canvas.getBoundingClientRect();
      return drag.start + ((event.clientX - r.left) / r.width) * drag.span;
    };
    const update = (event) => {
      const seconds = position(event);
      if (drag.mark)
        markSound(
          deck,
          D.clamp(
            seconds - drag.offset,
            0,
            Math.max(0, deck.duration - Number($("move-span").value)),
          ),
        );
      else seek(deck, seconds);
    };
    canvas.onpointerdown = (event) => {
      if (!deck.track || event.button > 0) return;
      event.preventDefault();
      selectDeck(deck.index);
      if (activeMove?.deck === deck) stopMove();
      const span = full
          ? deck.duration
          : Math.min(deck.duration, (8 * 60) / deck.bpm),
        start = full ? 0 : deck.position - span / 2;
      drag = { span, start, mark: false, offset: 0 };
      const seconds = position(event),
        window = D.soundWindow(
          deck.cue,
          Number($("move-span").value),
          deck.duration,
        ),
        tolerance = (span / canvas.getBoundingClientRect().width) * 4;
      const inMark =
        deck.marked &&
        seconds >= window.start - tolerance &&
        seconds <= window.end + tolerance;
      drag.mark = event.shiftKey || inMark;
      drag.offset = inMark && !event.shiftKey ? seconds - window.start : 0;
      if (!full) deck.waveView = { start };
      canvas.setPointerCapture(event.pointerId);
      update(event);
    };
    canvas.onpointermove = (event) => {
      if (drag) update(event);
    };
    const finish = () => {
      drag = null;
      deck.waveView = null;
    };
    canvas.onpointerup =
      canvas.onpointercancel =
      canvas.onlostpointercapture =
        finish;
    canvas.onkeydown = (event) => {
      if (["ArrowRight", "ArrowLeft"].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        const next =
          deck.position +
          ((event.key === "ArrowRight" ? 1 : -1) * 60) / deck.bpm;
        if (event.shiftKey) markSound(deck, next);
        else seek(deck, next);
      }
    };
  }
  platter.onkeydown = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      seek(deck, deck.position + (e.key === "ArrowRight" ? 0.1 : -0.1));
    }
  };
  for (const type of ["dragenter", "dragover"])
    ui.addEventListener(type, (e) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        ui.classList.add("drag-over");
      }
    });
  ui.addEventListener("dragleave", (e) => {
    if (!ui.contains(e.relatedTarget)) ui.classList.remove("drag-over");
  });
  ui.addEventListener("drop", (e) => {
    e.preventDefault();
    ui.classList.remove("drag-over");
    const file = e.dataTransfer?.files[0];
    if (file) {
      selectDeck(deck.index);
      load(deck, localTrack(file), file);
    }
  });
}
// One streaming audition voice, separate from deck processing and recording.
class CrateAudition {
  constructor(media, update, reportError, destination = () => "") {
    Object.assign(this, { media, update, reportError, destination });
    this.outputName = "normal output";
    this.track = null;
    this.loading = false;
    this.serial = 0;
    media.preload = "none";
    media.volume = 0.6;
    media.addEventListener("playing", () => {
      this.loading = false;
      this.update();
    });
    media.addEventListener("pause", () => this.update());
    media.addEventListener("ended", () => this.stop());
    media.addEventListener("error", () => {
      if (!this.track) return;
      const title = this.track.title;
      this.stop();
      this.reportError(
        "Could not preview " +
          title +
          ". The source may be unavailable or this browser cannot play its audio. Refresh the crate or try another copy.",
      );
    });
  }
  routeOutput() {
    // Use the already-authorized headphones device; no second chooser or bus.
    const apply = async () => {
      const sink = this.destination();
      if (sink && typeof this.media.setSinkId !== "function")
        throw new Error(
          "This browser cannot route the crate preview to the selected output.",
        );
      if (
        typeof this.media.setSinkId === "function" &&
        this.media.sinkId !== sink
      )
        await this.media.setSinkId(sink);
      this.outputName = sink ? "headphones" : "normal output";
      this.update();
    };
    this.routing = (this.routing || Promise.resolve())
      .catch(() => {})
      .then(apply);
    return this.routing;
  }
  key(track) {
    return JSON.stringify([track.node, track.id]);
  }
  active(track) {
    return (
      this.track &&
      this.key(this.track) === this.key(track) &&
      (this.loading || !this.media.paused)
    );
  }
  stop() {
    ++this.serial;
    this.track = null;
    this.loading = false;
    this.media.pause();
    this.media.removeAttribute("src");
    this.media.load();
    this.update();
  }
  async toggle(track) {
    if (this.active(track)) {
      this.stop();
      return;
    }
    if (!this.track || this.key(this.track) !== this.key(track)) {
      this.stop();
      this.track = track;
      this.media.src = track.audio_url;
    }
    const serial = ++this.serial;
    this.loading = true;
    this.update();
    try {
      const sink = this.destination();
      if ((this.media.sinkId || "") !== sink) {
        await this.routeOutput();
        if (serial !== this.serial) return;
      }
      await this.media.play();
      if (serial !== this.serial) return;
      this.loading = false;
      this.update();
    } catch (error) {
      // Closing the crate or selecting another song cancels a pending play.
      if (serial !== this.serial) return;
      this.stop();
      this.reportError("Could not start this preview: " + error.message);
    }
  }
}
const crateAudition = new CrateAudition(
  $("crate-preview-audio"),
  () => {
    const track = crateAudition.track;
    $("crate-preview").hidden = !track;
    $("crate-preview-title").textContent = track
      ? [track.title, track.artist].filter(Boolean).join(" · ")
      : "";
    $("crate-preview-status").textContent = !track
      ? ""
      : crateAudition.loading
        ? "Loading preview…"
        : crateAudition.media.paused
          ? "Preview paused"
          : "Preview · " +
            (audio.headphones?.mode === "separate"
              ? "headphones"
              : "main output") +
            " · outside the recorded mix";
    document.querySelectorAll("[data-crate-preview]").forEach((button) => {
      const active =
        track &&
        button.dataset.cratePreview === crateAudition.key(track) &&
        crateAudition.active(track);
      button.textContent = active ? "Stop" : "Play";
      button.setAttribute("aria-pressed", String(!!active));
      button.setAttribute(
        "aria-label",
        (active ? "Stop" : "Play") + " preview of " + button.dataset.title,
      );
    });
  },
  (message) => {
    $("library-status").textContent = message;
  },
  () =>
    audio.headphones?.mode === "separate"
      ? audio.headphones.player.sinkId || ""
      : typeof audio.ctx?.sinkId === "string"
        ? audio.ctx.sinkId
        : "",
);
async function syncCratePreviewOutput() {
  try {
    await crateAudition.routeOutput();
  } catch (error) {
    crateAudition.stop();
    status(
      "Crate preview output unavailable. Choose headphones again or use normal output. " +
        error.message,
      true,
    );
  }
}
$("crate-preview-stop").onclick = () => crateAudition.stop();
$("crate-dialog").addEventListener("close", () => crateAudition.stop());
function openCrate() {
  clearGestures();
  if (!$("crate-dialog").open) $("crate-dialog").showModal();
  renderLocalCrate();
  (STANDALONE ? $("files").closest("label") : $("search")).focus();
}
$("library-open").onclick = openCrate;
$("mixer-open").onclick = () => {
  clearGestures();
  $("mixer-dialog").showModal();
  outputs.refresh().catch((error) => outputs.message(error.message));
};
$("crate-albums").onclick = () => {
  crateMode = "albums";
  crateAlbum = null;
  refreshLibrary();
};
$("crate-tracks").onclick = () => {
  crateMode = "tracks";
  crateAlbum = null;
  refreshLibrary();
};
$("crate-back").onclick = () => {
  crateAlbum = null;
  crateMode = "albums";
  $("search").value = "";
  refreshLibrary();
};
function renderAlbums(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = [row.node, row.artist, row.album].join("\u001f");
    if (!groups.has(key))
      groups.set(key, {
        node: row.node,
        artist: row.artist,
        album: row.album,
        cover: row.cover_url,
        tracks: [],
      });
    groups.get(key).tracks.push(row);
  }
  const fragment = document.createDocumentFragment();
  for (const group of [...groups.values()].slice(0, libraryLimit)) {
    const button = document.createElement("button");
    button.className = "album-card";
    button.setAttribute(
      "aria-label",
      "Open album " +
        (group.album || "Singles") +
        " — " +
        (group.artist || "Unknown artist"),
    );
    const cover = document.createElement("span");
    cover.className = "album-cover";
    const fallback = document.createElement("span");
    fallback.textContent = (group.artist || group.album || "M")
      .slice(0, 2)
      .toUpperCase();
    cover.append(fallback);
    if (group.cover) {
      const img = document.createElement("img");
      img.src = group.cover;
      img.alt = "";
      img.loading = "lazy";
      img.onerror = () => img.remove();
      cover.append(img);
    }
    const title = document.createElement("strong");
    title.textContent = group.album || "Singles";
    const artist = document.createElement("small");
    artist.textContent = group.artist || "Unknown artist";
    button.append(cover, title, artist);
    button.onclick = () => {
      crateAlbum = group;
      crateMode = "tracks";
      $("search").value = group.album || group.artist || "";
      libraryLimit = 80;
      refreshLibrary();
    };
    fragment.append(button);
  }
  $("album-crate").replaceChildren(fragment);
  $("library-count").textContent =
    Math.min(groups.size, libraryLimit) +
    " albums shown · " +
    libraryTotal +
    " albums matched";
  $("more").textContent = "More albums";
  $("more").hidden =
    groups.size <= libraryLimit && library.length >= libraryTotal;
}
function renderLibrary() {
  const query = $("search").value.trim().toLowerCase(),
    matches = library.filter((row) =>
      [row.title, row.artist, row.album, row.node]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  $("tracks").hidden = crateMode === "albums";
  $("album-crate").hidden = crateMode !== "albums";
  $("crate-back").hidden = !crateAlbum;
  $("crate-album-name").textContent = crateAlbum?.album || "";
  $("crate-albums").setAttribute(
    "aria-pressed",
    String(crateMode === "albums"),
  );
  $("crate-tracks").setAttribute(
    "aria-pressed",
    String(crateMode === "tracks"),
  );
  if (crateMode === "albums") {
    renderAlbums(matches);
    return;
  }
  const fragment = document.createDocumentFragment();
  matches
    .filter(
      (row) =>
        !crateAlbum ||
        (row.album === crateAlbum.album &&
          row.artist === crateAlbum.artist &&
          row.node === crateAlbum.node),
    )
    .slice(0, libraryLimit)
    .forEach((track, index) => {
      const row = document.createElement("div");
      row.className = "track-row";
      const number = document.createElement("span");
      number.className = "track-index";
      number.textContent = String(index + 1).padStart(2, "0");
      const main = document.createElement("div");
      main.className = "track-main";
      const title = document.createElement("strong");
      title.textContent = track.title;
      const artist = document.createElement("small");
      artist.textContent = [
        track.artist || "Unknown artist",
        track.node || "This device",
        track.format || "AUDIO",
      ].join(" · ");
      main.append(title, artist);
      const album = document.createElement("span");
      album.className = "track-album";
      album.textContent = track.album || "—";
      const duration = document.createElement("span");
      duration.className = "track-duration";
      duration.textContent = D.time(Number(track.duration) || NaN);
      const buttons = document.createElement("div");
      buttons.className = "track-load";
      const preview = document.createElement("button");
      preview.dataset.cratePreview = crateAudition.key(track);
      preview.dataset.title = track.title;
      preview.className = "track-preview";
      preview.onclick = () => crateAudition.toggle(libraryTrack(track));
      buttons.append(preview);
      for (const i of [0, 1]) {
        const button = document.createElement("button");
        button.textContent = "Load " + (i ? "B" : "A");
        button.setAttribute(
          "aria-label",
          "Load " + track.title + " on deck " + (i ? "B" : "A"),
        );
        button.onclick = async () => {
          selectDeck(i);
          button.disabled = true;
          button.textContent = "Loading…";
          const ok = await load(decks[i], libraryTrack(track));
          button.disabled = false;
          button.textContent = "Load " + (i ? "B" : "A");
          if (ok) $("crate-dialog").close();
          else $("library-status").textContent = $("status").textContent;
        };
        buttons.append(button);
      }
      row.append(number, main, album, duration, buttons);
      fragment.append(row);
    });
  $("tracks").replaceChildren(fragment);
  crateAudition.update();
  $("more").textContent = "More tracks";
  $("more").hidden =
    matches.length <= libraryLimit && library.length >= libraryTotal;
  $("library-count").textContent = libraryTotal + " tracks";
  if (!matches.length)
    $("library-status").textContent = library.length
      ? "No matches. Try another artist or title."
      : "No Fabric music found. Add audio files or load the demo set.";
  else if (!$("library-status").dataset.error)
    $("library-status").textContent =
      "Load either deck. Your library files stay where they are.";
}
async function refreshLibrary(append = false) {
  if (STANDALONE) {
    library = [];
    libraryTotal = 0;
    renderLibrary();
    $("library-status").textContent =
      "Your music stays on this device. Add audio files or try the Demo set.";
    return;
  }

  const serial = ++libraryRequest;
  libraryAbort?.abort();
  const controller = new AbortController();
  libraryAbort = controller;
  const timer = setTimeout(() => controller.abort(), 15000),
    query = $("search").value.trim().slice(0, 200),
    offset = append ? library.length : 0;
  $("refresh").disabled = true;
  $("library-status").textContent = "Reading your Fabric music catalog…";
  try {
    const response = await fetch(
      "/api/mix/library?" +
        new URLSearchParams({
          q: query,
          offset,
          view: crateMode === "albums" ? "albums" : "tracks",
        }),
      { signal: controller.signal },
    );
    if (!response.ok)
      throw new Error("Library unavailable (HTTP " + response.status + ").");
    const value = await response.json();
    if (serial !== libraryRequest) return;
    libraryTotal = Number(value.total) || 0;
    const rows = Array.isArray(value.entries) ? value.entries : [];
    library = append ? library.concat(rows) : rows;
    delete $("library-status").dataset.error;
    renderLibrary();
    if (value.errors?.length || value.refreshing)
      $("library-status").textContent =
        "Showing available music. Some nodes may be asleep or refreshing; use Refresh library to check again.";
  } catch (error) {
    if (serial !== libraryRequest) return;
    $("library-status").dataset.error = "true";
    $("library-status").textContent =
      (error.name === "AbortError"
        ? "The Fabric did not respond in time."
        : error.message) + " Local files and Demo set still work.";
  } finally {
    clearTimeout(timer);
    if (serial === libraryRequest) $("refresh").disabled = false;
  }
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function toggleRecord() {
  if (recording) {
    stopRecord();
    return;
  }
  await audio.ensure();
  if (!window.MediaRecorder)
    throw new Error("Recording is not supported by this browser.");
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
  const chunks = [],
    rec = new MediaRecorder(
      audio.stream.stream,
      type ? { mimeType: type } : undefined,
    );
  recording = rec;
  recordStarted = performance.now();
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  rec.onstop = () => {
    const extension = rec.mimeType.includes("mp4")
      ? "m4a"
      : rec.mimeType.includes("ogg")
        ? "ogg"
        : "webm";
    if (chunks.length)
      download(
        new Blob(chunks, { type: rec.mimeType }),
        "Mercury Mix " +
          new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") +
          "." +
          extension,
      );
    status(
      chunks.length
        ? "Your mix recording was exported to this device."
        : "No audio data was captured. Try recording again.",
      !chunks.length,
    );
  };
  rec.onerror = (e) => {
    fail(e.error || "Recording failed.");
    stopRecord();
  };
  rec.start(1000);
  $("record").classList.add("recording");
  $("record").lastChild.textContent = "Stop & export";
  $("record-time").hidden = false;
  status("Recording the master mix. Stop & export saves it to this device.");
}
function stopRecord() {
  if (!recording) return;
  const rec = recording;
  recording = null;
  if (rec.state !== "inactive") rec.stop();
  $("record").classList.remove("recording");
  $("record").lastChild.textContent = "Record mix";
  $("record-time").hidden = true;
}
function captureSet() {
  const value = {
    format: "mercury-mix-set",
    version: 1,
    prefs,
    crossfade,
    selected,
    master: masterVolume,
    soundSpan: Number($("move-span").value),
    decks: decks.map((deck) => ({
      track: deck.track
        ? {
            kind: deck.track.kind,
            id: deck.track.id,
            node: deck.track.node,
            title: deck.track.title,
            artist: deck.track.artist,
            localName: deck.track.localName,
            localKey: deck.track.localKey,
            annotationKey: deck.track.annotationKey,
            demo: deck.track.demo,
            starter: deck.track.starter,
          }
        : null,
      recordNote: deck.recordNote || "",
      bpm: deck.bpm,
      grid: deck.grid,
      pitch: deck.pitch,
      cues: deck.cues,
      cue: deck.cue,
      scratchSlot: deck.scratchSlot,
      scratchSpans: deck.scratchSpans,
      scratchSettings: deck.scratchSettings,
      marked: deck.marked,
      position: deck.position,
      reverse: deck.reverse,
      slip: deck.slip,
      dub: deck.dub,
      loop: deck.loop,
      controls: Object.fromEntries(
        ["eq-low", "eq-mid", "eq-high", "filter", "echo", "volume"].map((k) => [
          k,
          Number(deck.ui.querySelector("." + k).value),
        ]),
      ),
    })),
  };
  for (const [i, saved] of pendingLocalDecks)
    if (!decks[i].track) value.decks[i] = saved;
  return value;
}
function saveSet() {
  const value = captureSet();
  download(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
    "Mercury Mix set.json",
  );
  status("Set saved. Audio files are referenced, not copied into the set.");
}
function applyDeckState(deck, saved) {
  deck.bpm = D.clamp(Number(saved.bpm) || 120, 40, 240);
  deck.grid = D.clamp(Number(saved.grid) || 0, 0, deck.duration);
  deck.cue = D.clamp(Number(saved.cue) || 0, 0, deck.duration);
  deck.pitch = D.clamp(Number(saved.pitch) || 0, -25, 25);
  deck.cues = [0, 1, 2, 3].map((n) =>
    saved.cues?.[n] !== null && Number.isFinite(saved.cues?.[n])
      ? D.clamp(saved.cues[n], 0, deck.duration)
      : null,
  );
  deck.scratchSlot = Number.isInteger(saved.scratchSlot)
    ? D.clamp(saved.scratchSlot, 0, 3)
    : 0;
  deck.scratchSpans = [0, 1, 2, 3].map((i) =>
    Number.isFinite(saved.scratchSpans?.[i])
      ? D.clamp(saved.scratchSpans[i], 0.001, 2)
      : null,
  );
  deck.scratchSettings = MercurySession.marks(
    saved,
    deck.duration,
  ).scratchSettings;
  deck.marked = saved.marked !== false && deck.cues[deck.scratchSlot] !== null;
  for (const [key, bounds] of Object.entries({
    "eq-low": [-12, 12],
    "eq-mid": [-12, 12],
    "eq-high": [-12, 12],
    filter: [-1, 1],
    echo: [0, 0.7],
    volume: [0, 1.25],
  }))
    if (Number.isFinite(saved.controls?.[key]))
      deck.ui.querySelector("." + key).value = D.clamp(
        saved.controls[key],
        ...bounds,
      );
  deck.ui.querySelector(".bpm").value = deck.bpm.toFixed(1);
  deck.dub = !!saved.dub;
  deck.ui.querySelector(".dub").setAttribute("aria-pressed", String(deck.dub));
  applyFX(deck);
  seek(deck, Number(saved.position) || 0);
  if (saved.reverse) reverse(deck);
  if (saved.slip) slip(deck);
  if (
    saved.loop &&
    Number.isFinite(saved.loop.start) &&
    Number.isFinite(saved.loop.end)
  ) {
    const start = D.clamp(saved.loop.start, 0, deck.duration),
      end = D.clamp(saved.loop.end, 0, deck.duration);
    if (end > start + 0.02) {
      deck.loop = { start, end, beats: Number(saved.loop.beats) || 4 };
      audio.send(deck, "loop", { value: true, start, end });
      deck.ui
        .querySelectorAll("[data-loop]")
        .forEach((b) =>
          b.classList.toggle(
            "active",
            Number(b.dataset.loop) === deck.loop.beats,
          ),
        );
    }
  }
  renderCues(deck);
  deck.recordNote = String(saved.recordNote || "").slice(0, 500);
  renderScratchMarks();
}
async function openSet(file) {
  if (file.size > 64000) throw new Error("This set file is too large.");
  const value = JSON.parse(await file.text());
  if (
    value.format !== "mercury-mix-set" ||
    value.version !== 1 ||
    !Array.isArray(value.decks) ||
    value.decks.length !== 2
  )
    throw new Error("Choose a Mercury Mix set file.");
  await records.ready;
  pendingLocalDecks.clear();
  await audio.ensure();
  if (value.prefs && typeof value.prefs === "object") {
    const p = value.prefs;
    prefs = {
      hand: p.hand === "right" ? "right" : "left",
      curve: p.curve === "cut" ? "cut" : "smooth",
      release: ["cut", "return-a", "return-b"].includes(p.release)
        ? p.release
        : "latch",
      hamster: !!p.hamster,
      theme: p.theme === "paper" ? "paper" : "night",
      keyboard: p.keyboard === "fader" ? "fader" : "moves",
      padLayout: p.padLayout === "grid" ? "grid" : "keyboard",
      scratchRelease: p.scratchRelease === "play" ? "play" : "finish",
      pace: Number.isFinite(p.pace) ? D.clamp(p.pace, 0.5, 1.5) : 1,
      feel: Number.isFinite(p.feel)
        ? D.clamp(p.feel, 0, MercuryMoves.MAX_FEEL)
        : 0.03,
    };
    persist();
    applyPrefs();
  }
  let localMissing = false;
  for (let i = 0; i < 2; i++) {
    const saved = value.decks[i] || {},
      track = saved.track;
    const deck = decks[i];
    let loaded = false;
    if (track?.kind === "starter" && [0, 1].includes(track.starter))
      loaded = await load(deck, starterTrack(track.starter));
    else if (track?.kind === "demo" && [0, 1].includes(track.demo))
      loaded = await load(deck, {
        kind: "demo",
        demo: track.demo,
        title: track.demo ? "Glass Transit" : "Neon Relay",
        artist: "Mercury sessions · original demo",
      });
    else if (
      !STANDALONE &&
      track?.kind === "fabric" &&
      typeof track.id === "string" &&
      typeof track.node === "string" &&
      track.id.length < 300 &&
      track.node.length < 200
    )
      loaded = await load(
        deck,
        libraryTrack({
          id: track.id,
          node: track.node,
          title: safeText(track.title, "Saved record"),
          artist: safeText(track.artist),
        }),
      );
    else if (
      track?.kind === "local" &&
      (await records.cached(track.localKey))?.file
    ) {
      const row = records.files.get(track.localKey);
      loaded = await load(
        deck,
        { ...localTrack(row.file), ...track },
        row.file,
      );
    } else {
      stopDeck(deck);
      if (["local", "fabric"].includes(track?.kind))
        pendingLocalDecks.set(i, saved);
      deck.track = null;
      deck.duration = 0;
      metadata(deck);
      localMissing = localMissing || ["local", "fabric"].includes(track?.kind);
      continue;
    }
    if (!loaded)
      throw new Error(
        "Could not restore this set’s audio. Check the library connection and try again.",
      );
    applyDeckState(deck, saved);
  }
  crossfade = D.clamp(Number(value.crossfade) || 0, 0, 1);
  masterVolume = Number.isFinite(value.master)
    ? D.clamp(value.master, 0, 1)
    : 0.8;
  $("master").value = masterVolume;
  audio.smooth(audio.master.gain, masterVolume);
  if (Number.isFinite(value.soundSpan))
    setSoundLength(D.clamp(value.soundSpan, 0.001, 2));
  if (
    Number.isInteger(value.selected) &&
    value.selected >= 0 &&
    value.selected < 2
  )
    selectDeck(value.selected);
  restoreScratchSettings(decks[selected]);
  renderScratchMarks();
  updateGain();
  status(
    localMissing
      ? "Set opened. Select the local audio files again to restore those decks."
      : "Set opened. Decks are paused and ready.",
  );
}
function renderMoves() {
  document.querySelectorAll("[data-move]").forEach((button) => {
    const live = activeMove?.id === button.dataset.move;
    button.classList.toggle("active", live);
    button.setAttribute("aria-pressed", String(live));
  });
}
function stopMove() {
  if (!activeMove) return;
  const deck = activeMove.deck;
  audio.send(deck, "gesture-stop");
  activeMove = null;
  deck.performing = false;
  updateGain();
  renderMoves();
}
async function startMove(move, key, intensity = 1) {
  const deck = decks[selected];
  if (!deck.track) {
    status("Load a track on the selected deck, then mark a sound to scratch.");
    return;
  }
  if (deck.duration - deck.cue < 0.01) {
    status("Mark a sound before the end of the track.", true);
    return;
  }
  stopMove();
  const current = {
    id: move.id,
    key,
    token: ++moveSerial,
    deck,
    released: false,
    resume: false,
    manualFader: held.size > 0,
  };
  activeMove = current;
  renderMoves();
  try {
    await audio.ensure();
    if (activeMove !== current) return;
    const other = decks[1 - deck.index];
    const tempo = other.playing
      ? other.bpm * rate(other)
      : deck.bpm * rate(deck);
    const span = Math.min(
      Number($("move-span").value),
      deck.duration - deck.cue - 2 / SOURCE_RATE,
    );
    const phrase =
      move.id === "audition"
        ? {
            points: move.points,
            span,
            seconds: Math.max(0.1, span / rate(deck)),
          }
        : MercuryMoves.plan(
            move,
            span,
            tempo,
            Number($("move-pace").value),
            prefs.feel,
            Math.floor(Math.random() * 4294967296),
          );
    audio.send(deck, "gesture", {
      token: current.token,
      cue: deck.cue,
      ...MercuryMoves.express(phrase, intensity),
      restore: move.restore !== false,
    });
    if (current.released)
      audio.send(deck, "gesture-release", {
        token: current.token,
        resume: current.resume,
      });
    $("move-status").textContent =
      (deck.index ? "B" : "A") +
      " · " +
      move.name +
      " · cue " +
      D.time(deck.cue) +
      " · " +
      Math.round(tempo) +
      " BPM · " +
      phrase.seconds.toFixed(1) +
      "s phrase. " +
      (current.released ? "One phrase." : "Hold to repeat; release to finish.");
  } catch (error) {
    if (activeMove === current) stopMove();
    fail(error);
  }
}
function releaseMove(key, finishOnly = false) {
  if (activeMove?.key !== key) return;
  activeMove.released = true;
  activeMove.resume = !finishOnly && prefs.scratchRelease === "play";
  audio.send(activeMove.deck, "gesture-release", {
    token: activeMove.token,
    resume: activeMove.resume,
  });
}
for (const move of MercuryMoves.moves) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.move = move.id;
  const key = document.createElement("kbd"),
    name = document.createElement("strong"),
    hint = document.createElement("small");
  key.textContent = move.key.toUpperCase();
  name.textContent = move.name;
  hint.textContent = move.hint;
  button.append(key, name, hint);
  button.setAttribute("aria-pressed", "false");
  button.onpointerdown = (event) => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    startMove(MercuryMoves.byKey(move.key), move.key);
  };
  button.onpointerup = () => releaseMove(move.key);
  button.onpointercancel = stopMove;
  button.onlostpointercapture = () => releaseMove(move.key);
  button.onkeydown = (event) => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) startMove(MercuryMoves.byKey(move.key), move.key);
    }
  };
  button.onkeyup = (event) => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      releaseMove(move.key);
    }
  };
  button.onclick = (event) => {
    if (event.detail === 0) {
      startMove(MercuryMoves.byKey(move.key), move.key);
      releaseMove(move.key);
    }
  };
  $("move-pads").append(button);
}
$("keyboard-mode").onchange = (event) => {
  clearGestures();
  prefs.keyboard = event.target.value;
  persist();
  applyPrefs();
};
$("moves-shortcut").onclick = () => {
  document.querySelector(".moves-panel").scrollIntoView({ behavior: "smooth" });
  $("moves-shortcut").focus({ preventScroll: true });
};
document
  .querySelectorAll("[data-scratch-mark]")
  .forEach(
    (button) =>
      (button.onclick = (event) =>
        scratchMark(
          decks[selected],
          Number(button.dataset.scratchMark),
          event.shiftKey,
        )),
  );
$("move-span").onchange = () => {
  const deck = decks[selected];
  if (deck.marked)
    deck.scratchSpans[deck.scratchSlot] = Number($("move-span").value);
  rememberScratchSettings(deck);
  renderScratchMarks();
};
$("erase-cue").onclick = () => toggleCueErase(decks[selected]);
$("move-release").value = prefs.scratchRelease;
$("move-release").onchange = (event) => {
  prefs.scratchRelease = event.target.value === "play" ? "play" : "finish";
  rememberScratchSettings();
  persist();
};
$("move-feel").oninput = (event) => {
  prefs.feel = Number(event.target.value);
  rememberScratchSettings();
  $("move-feel-value").textContent = Math.round(prefs.feel * 100) + "%";
  persist();
};
function markSoundHere() {
  stopMove();
  const deck = decks[selected];
  if (!deck.track) {
    status("Load a track on the selected deck first.");
    return;
  }
  markSound(deck, deck.position);
  $("move-status").textContent =
    "Deck " +
    (deck.index ? "B" : "A") +
    " sound marked at " +
    preciseTime(deck.cue) +
    ". Tap a move to play it.";
}
$("mark-sound").onclick = markSoundHere;
$("pad-layout").onclick = () => {
  prefs.padLayout = prefs.padLayout === "grid" ? "keyboard" : "grid";
  persist();
  renderPadLayout();
};
$("audition-sound").onclick = () => {
  const move = {
    id: "audition",
    name: "Marked sound",
    points: [
      [0, 0, 1],
      [1, 1, 0],
    ],
    beats: 1,
  };
  startMove(move, "audition");
  releaseMove("audition");
};
function updatePaceLabel() {
  const value = Number($("move-pace").value);
  $("move-pace-value").textContent =
    (value < 0.85 ? "Gentle" : value > 1.15 ? "Sharp" : "Natural") +
    " · " +
    value.toFixed(2) +
    "×";
}
$("move-pace").oninput = () => {
  prefs.pace = Number($("move-pace").value);
  rememberScratchSettings();
  persist();
  updatePaceLabel();
};
$("stop-moves").onclick = () => {
  stopMove();
  $("move-status").textContent = "Moves stopped. Main mix restored.";
};
function faderKeys() {
  const value = D.keyPosition(held, prefs.hand);
  if (value !== null) {
    crossfade = value;
    updateGain();
  } else {
    const resting = D.releasePosition(prefs.release, selected, prefs.hamster);
    if (resting !== null) {
      crossfade = resting;
      updateGain();
    }
  }
}
function clearGestures() {
  stopMove();
  if (pads?.capture) pads.release(pads.capture.index);
  held.clear();
  tHeld = false;
  for (const deck of decks) {
    if (deck.grabbed) grab(deck, false);
    bend(deck, 1);
  }
  if (prefs.release !== "latch") faderKeys();
}
function typing(target) {
  return (
    target instanceof Element &&
    !!target.closest("input,textarea,select,[contenteditable=true],dialog")
  );
}
document.addEventListener("keydown", (e) => {
  if (document.body.classList.contains("studio-open")) return;
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
  const key = e.key.toLowerCase(),
    bank = D.faderBank(prefs.hand);
  if (key === "escape") {
    stopMove();
    return;
  }
  const sampleIndex = MercurySampler.keyIndex(key, e.shiftKey);
  if (sampleIndex >= 0) {
    e.preventDefault();
    if (!e.repeat) pads.trigger(sampleIndex).catch(fail);
    return;
  }
  const move = prefs.keyboard === "moves" && MercuryMoves.byKey(key);
  if (move) {
    e.preventDefault();
    if (!e.repeat) startMove(move, key);
    return;
  }
  if (bank.includes(key)) {
    e.preventDefault();
    if (activeMove) activeMove.manualFader = true;
    held.add(key);
    faderKeys();
    return;
  }
  if ([...D.faderBank("left"), ...D.faderBank("right")].includes(key)) {
    e.preventDefault();
    return;
  }
  if (e.repeat) return;
  const deck = decks[selected];
  if (key === "1" || key === "2") {
    e.preventDefault();
    selectDeck(Number(key) - 1);
  } else if (key === " " && !e.target.closest("button")) {
    e.preventDefault();
    play(deck).catch(fail);
  } else if (key === "backspace") {
    e.preventDefault();
    cue(deck);
  } else if (key === "r" && e.shiftKey) reverse(deck);
  else if (key === "b") slip(deck);
  else if (key === "arrowleft" || key === "arrowright") {
    e.preventDefault();
    bend(deck, key === "arrowleft" ? 0.96 : 1.04);
  } else if (key === "t" && e.shiftKey) {
    e.preventDefault();
    tHeld = true;
    grab(deck, true);
  }
});
document.addEventListener("keyup", (e) => {
  const key = e.key.toLowerCase();
  releaseMove(key);
  if (held.delete(key)) faderKeys();
  if (key === "t") {
    tHeld = false;
    decks.forEach((d) => {
      if (d.grabbed) grab(d, false);
    });
  }
  if (key === "arrowleft" || key === "arrowright")
    decks.forEach((d) => bend(d, 1));
});
window.addEventListener("blur", () => {
  clearGestures();
  pads?.stop();
});
document.querySelectorAll(".file-button").forEach((label) =>
  label.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      label.querySelector("input").click();
    }
  }),
);
for (const deck of decks) bindDeck(deck);
pads = new MercurySampler({
  onRender: renderMidiHints,
  context: () => (audio.ready && audio.master ? audio.ctx : null),
  ensure: () => audio.ensure(),
  selected: () => selected,
  decks,
  output: () => audio.master,
  onBus: (bus) => audio.effects?.add("pads", bus),
  status,
});
selectDeck(0);
applyPrefs();
$("audio").onclick = () =>
  audio
    .ensure()
    .then(() => status("Audio is ready on this device."))
    .catch(fail);
$("demo").onclick = () => demoSet().catch(fail);
$("scratch-starters").onclick = () => $("starter-dialog").showModal();
document.querySelectorAll("[data-starter-load]").forEach(
  (button) =>
    (button.onclick = async () => {
      if (projectBusy) return;
      const index = Number(button.dataset.starterLoad),
        target = Number(button.dataset.deck);
      button.disabled = true;
      try {
        if (await load(decks[target], starterTrack(index))) {
          selectDeck(target);
          $("starter-dialog").close();
          status(
            "Scratch starter ready on deck " +
              (target ? "B" : "A") +
              ". Marks 1–4 select: " +
              SCRATCH_STARTERS[index].sounds.join(" · ") +
              ". Tap a scratch move to try it.",
          );
        }
      } catch (error) {
        fail(error);
      } finally {
        button.disabled = false;
      }
    }),
);
$("controls").onclick = () => {
  $("help").showModal();
  clearGestures();
};
$("fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    status("Full screen is not available in this browser.", true);
  }
};
function updateHeadphones() {
  if (!audio.headphones) return;
  audio.headphones.cues = [
    $("listen-a").getAttribute("aria-pressed") === "true",
    $("listen-b").getAttribute("aria-pressed") === "true",
  ];
  audio.headphones.set(
    Number($("cue-blend").value),
    Number($("cue-level").value),
  );
}
for (const id of ["listen-a", "listen-b"])
  $(id).onclick = async () => {
    try {
      await audio.ensure();
      $(id).setAttribute(
        "aria-pressed",
        String($(id).getAttribute("aria-pressed") !== "true"),
      );
      updateHeadphones();
    } catch (error) {
      fail(error);
    }
  };
$("cue-blend").oninput = $("cue-level").oninput = updateHeadphones;
$("cue-route").onchange = async () => {
  try {
    await audio.ensure();
    const mode = $("cue-route").value;
    audio.headphones.route(mode, muted);
    if (mode === "separate") await audio.headphones.player.play();
    $("cue-status").textContent =
      mode === "preview"
        ? "Preview replaces what you hear here. The stereo main recording is unchanged."
        : mode === "split"
          ? "Split-cable mode: mono main on LEFT, mono cue on RIGHT. Use a DJ splitter to separate them."
          : mode === "separate"
            ? "Cue uses your chosen output; main stays on the system output. Choose different physical devices for private monitoring."
            : "Main output only. Cue monitoring is off.";
  } catch (error) {
    audio.headphones?.route("off", muted);
    $("cue-route").value = "off";
    fail(error);
  }
  outputs.cue =
    audio.headphones?.mode === "separate"
      ? audio.headphones.player.sinkId || ""
      : "";
  $("cue-device").value = outputs.cue;
  await syncCratePreviewOutput();
};
$("sync-all").onclick = () => sync(decks[1]);
$("swap").onclick = () => {
  $("console").classList.toggle("swapped");
};
document
  .querySelectorAll("[data-select]")
  .forEach((b) => (b.onclick = () => selectDeck(Number(b.dataset.select))));
for (const key of ["hand", "curve", "release"])
  $(key).onchange = (e) => {
    clearGestures();
    prefs[key] = e.target.value;
    persist();
    applyPrefs();
  };
$("hamster").onchange = (e) => {
  prefs.hamster = e.target.checked;
  persist();
  applyPrefs();
};
$("theme").onclick = () => {
  prefs.theme = prefs.theme === "paper" ? "night" : "paper";
  persist();
  applyPrefs();
};
$("crossfader").oninput = (e) => {
  if (activeMove) activeMove.manualFader = true;
  crossfade = Number(e.target.value);
  updateGain();
};
$("master").oninput = (e) => {
  masterVolume = Number(e.target.value);
  audio.smooth(audio.master?.gain, masterVolume);
};
$("mute").onclick = () => {
  muted = !muted;
  if (audio.headphones) audio.headphones.route(audio.headphones.mode, muted);
  if (audio.headphones?.mode === "separate")
    audio.headphones.player.play().catch(fail);
  $("mute").textContent = muted ? "Unmute output" : "Mute output";
  $("mute").setAttribute("aria-pressed", String(muted));
};
$("files").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  try {
    const added = [];
    for (const file of files) added.push(await records.add(file));
    renderLocalCrate();
    if (files.length && $("crate-dialog").open) $("crate-dialog").close();
    const pending = [...pendingLocalDecks.entries()];
    if (pending.length) {
      for (const [i, saved] of pending) {
        const row = added.find((r) =>
          saved.track?.localKey
            ? r.localKey === saved.track.localKey
            : r.localName === saved.track?.localName,
        );
        if (row) await load(decks[i], { ...row, kind: "local" }, row.file);
      }
    } else
      for (let i = 0; i < Math.min(2, added.length); i++)
        await load(
          decks[(selected + i) % 2],
          { ...added[i], kind: "local" },
          added[i].file,
        );
  } catch (error) {
    fail(error);
  }
};
$("refresh").onclick = () => refreshLibrary();
$("search").maxLength = 200;
$("search").oninput = () => {
  if (crateAlbum) {
    crateAlbum = null;
    crateMode = "albums";
  }
  libraryLimit = 80;
  renderLibrary();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => refreshLibrary(), 350);
};
$("more").onclick = () => {
  libraryLimit += 80;
  if (libraryLimit > library.length && library.length < libraryTotal)
    refreshLibrary(true);
  else renderLibrary();
};
$("save").onclick = saveSet;
$("open-set").onchange = (e) => {
  const file = e.target.files[0];
  if (file) openSet(file).catch(fail);
  e.target.value = "";
};
$("record").onclick = () => toggleRecord().catch(fail);
window.addEventListener("pagehide", (event) => {
  crateAudition.stop();
  if (event.persisted) {
    clearGestures();
    return;
  }
  cancelAnimationFrame(frame);
  decks.forEach((d) => d.abort?.abort());
  if (recording && recording.state !== "inactive") recording.stop();
  stopMove();
  pads?.stop();
  audio.headphones?.close();
  audio.ctx?.close();
});
const outputs = new MercuryOutputs({
  ensure: () => audio.ensure(),
  context: () => audio.ctx,
  syncPreview: syncCratePreviewOutput,
  stopPreview: () => crateAudition.stop(),
  cueBus: () => audio.headphones.level,
  cue: async (id) => {
    await audio.ensure();
    if (id) {
      await audio.headphones.separate({ deviceId: id }, muted);
      $("cue-route").querySelector('[value="separate"]').disabled = false;
      $("cue-route").value = "separate";
    } else {
      audio.headphones.route("off", muted);
      $("cue-route").value = "off";
    }
    await syncCratePreviewOutput();
  },
});
const lab = new MercuryLab.ScratchLab({
  prepare: () => {
    clearGestures();
    stopMove();
  },
  changed: () => {
    document.querySelectorAll("#move-pads button").forEach((button, i) => {
      const move = MercuryMoves.byKey(MercuryMoves.moves[i].key);
      button.dataset.move = move.id;
      button.querySelector("strong").textContent = move.name;
      button.querySelector("small").textContent = move.hint;
    });
  },
  play: async (move, repeat) => {
    if (!decks[selected].track)
      throw Error("Load a track on the selected deck first.");
    await startMove(move, "lab");
    if (!repeat) releaseMove("lab", true);
  },
  stop: () => {
    if (activeMove?.key === "lab") stopMove();
  },
  sample: (index) => {
    const deck = decks[index ?? selected];
    return deck.track
      ? {
          deck: deck.index,
          position: deck.position,
          gate: D.fader(crossfade, prefs.curve, prefs.hamster)[deck.index],
        }
      : null;
  },
  mark: (index, cue, span) => {
    const deck = decks[index];
    markSound(deck, cue);
    deck.scratchSpans[deck.scratchSlot] = Math.min(2, span);
    const old = $("move-span").querySelector("[data-recorded]");
    old?.remove();
    const option = document.createElement("option");
    option.dataset.recorded = "true";
    option.value = Math.min(2, span);
    option.textContent = "Recorded · " + span.toFixed(2) + "s";
    $("move-span").append(option);
    $("move-span").value = option.value;
    renderScratchMarks();
  },
});
const midi = new MercuryMidi.MercuryMidi({
  actions: [
    ...MercuryMoves.moves.map((move) => ({
      id: "scratch:" + move.key,
      name: "Scratch · " + move.name,
    })),
    ...Array.from({ length: MercurySampler.PAD_COUNT }, (_, i) => ({
      id: "sample:" + i,
      name: "Sample pad " + (i + 1),
    })),
    ...[0, 1].map((i) => ({
      id: "deck:" + i,
      name: "Select deck " + (i ? "B" : "A"),
    })),
    ...[0, 1, 2, 3].map((i) => ({
      id: "mark:" + i,
      name: "Select scratch mark " + (i + 1),
    })),
    { id: "play", name: "Play / pause selected deck" },
    { id: "dub", name: "Dub Space · selected deck" },
    { id: "slip", name: "Slip · selected deck" },
    { id: "reverse", name: "Reverse · selected deck" },
    { id: "length", name: "Cycle sound length" },
    { id: "mark-here", name: "Mark sound here" },
    { id: "erase-cue", name: "Erase cue · arm / cancel selected deck" },
    { id: "clear-mark", name: "Clear selected scratch mark" },
    { id: "release", name: "Toggle scratch release: finish / play" },
    { id: "cross:0", name: "Crossfader · deck A" },
    { id: "cross:0.5", name: "Crossfader · center" },
    { id: "cross:1", name: "Crossfader · deck B" },
    { id: "fader", name: "Crossfader (CC)" },
    ...["record", "stop", "play", "undo", "drums"].map((action) => ({
      id: "studio:" + action,
      name:
        "Studio · " +
        {
          record: "record / stop tape",
          stop: "stop tape",
          play: "play tape",
          undo: "undo last take",
          drums: "play / stop drums",
        }[action],
    })),
    ...["Kick", "Snare", "Hat", "Percussion"].map((name, i) => ({
      id: "drum:" + i,
      name: "Drum voice · " + name,
    })),
  ],
  ensure: () => audio.ensure(),
  holdScratch: () => prefs.scratchRelease === "play",
  bindingsChanged: (bindings) => {
    currentMidiBindings = bindings;
    renderMidiHints();
  },
  trigger: async (action, key, hold, intensity = 1) => {
    if (projectBusy) return;
    const [type, value] = action.split(":");
    if (type === "scratch") {
      await startMove(MercuryMoves.byKey(value), key, intensity);
      if (!hold) releaseMove(key, true);
    } else if (type === "sample")
      await pads.midiPress(Number(value), key, intensity);
    else if (type === "deck") selectDeck(Number(value));
    else if (type === "mark") scratchMark(decks[selected], Number(value));
    else if (type === "play") await play(decks[selected]);
    else if (type === "dub") dub(decks[selected]);
    else if (type === "slip") slip(decks[selected]);
    else if (type === "reverse") reverse(decks[selected]);
    else if (type === "length") cycleSoundLength();
    else if (type === "mark-here") markSoundHere();
    else if (type === "studio") {
      if (value === "drums") {
        await studio.ensure();
        if (studio.drumTimer) studio.stopDrums();
        else studio.startDrums(studio.ctx.currentTime + 0.06);
      } else await studio[value]();
    } else if (type === "drum") {
      await studio.ensure();
      studio.hit(Number(value), studio.ctx.currentTime, intensity);
    } else if (type === "erase-cue") toggleCueErase(decks[selected]);
    else if (type === "clear-mark")
      scratchMark(decks[selected], decks[selected].scratchSlot, true);
    else if (type === "release") cycleScratchRelease();
    else if (type === "cross") {
      if (activeMove) activeMove.manualFader = true;
      crossfade = Number(value);
      updateGain();
    }
  },
  release: (key, cancel = false) => {
    pads.midiRelease(key, cancel);
    if (cancel) {
      if (activeMove?.key === key) stopMove();
    } else releaseMove(key);
  },
  panic: () => {
    if (activeMove?.key?.startsWith("midi:")) stopMove();
  },
  fader: (value) => {
    if (projectBusy) return;
    if (activeMove) activeMove.manualFader = true;
    crossfade = value;
    updateGain();
  },
});
const studio = new MercuryStudio({
  workletURL: () => assetURL("mercury-studio-worklet.js"),
  effectsSource: (id, node) => audio.effects?.add(id, node),
  effectsReturn: () => audio.effects?.return,
  ensure: () => audio.ensure(),
  output: () => audio.master,
  impulse: () => audio.impulse,
  tempo: () => decks[selected].bpm * rate(decks[selected]),
  pad: (index) => {
    const slot = pads.slots[index];
    if (!slot) return null;
    const clip = {
      left: slot.buffer ? slot.buffer.getChannelData(0) : slot.left,
      right: slot.buffer ? slot.buffer.getChannelData(1) : slot.right,
    };
    const span = MercurySampler.bounds(
      clip.left.length / slot.rate,
      slot.start,
      slot.end,
    );
    const from = Math.floor(span.start * slot.rate),
      to = Math.floor(span.end * slot.rate);
    return MercuryStudioCore.resample(
      { left: clip.left.slice(from, to), right: clip.right.slice(from, to) },
      slot.rate,
      audio.ctx.sampleRate,
      audio.ctx.sampleRate * 8,
    );
  },
  sources: () => {
    if (!pads.bus) {
      pads.bus = audio.ctx.createGain();
      pads.bus.gain.value = Number($("sample-level").value);
      pads.bus.connect(audio.master);
      audio.effects?.add("pads", pads.bus);
    }
    return {
      "deck-a": decks[0].track ? decks[0].nodes.sum : null,
      "deck-b": decks[1].track ? decks[1].nodes.sum : null,
      pads: pads.slots.some(Boolean) ? pads.bus : null,
      mix: audio.master,
    };
  },
});
if (["#tape", "#drums"].includes(location.hash))
  studio.show(location.hash.slice(1));

function applyRecordMarks(deck, raw) {
  const value = MercurySession.marks(raw, deck.duration);
  deck.cues = value.cues;
  deck.scratchSpans = value.scratchSpans;
  deck.scratchSettings = value.scratchSettings;
  deck.scratchSlot = value.scratchSlot;
  deck.recordNote = value.note;
  deck.marked = deck.cues[deck.scratchSlot] !== null;
  deck.cue = deck.marked ? deck.cues[deck.scratchSlot] : 0;
  renderCues(deck);
  if (deck.index === selected) {
    restoreScratchSettings(deck);
    renderScratchMarks();
  }
  draw(deck);
}
function recordMarks(deck) {
  return MercurySession.marks(
    { ...deck, note: deck.recordNote },
    deck.duration,
  );
}
let localPreviewURL = null,
  missingRecords = new Map();
function renderLocalCrate() {
  const fragment = document.createDocumentFragment();
  for (const key of records.active) {
    const record =
      records.files.get(key) ||
      missingRecords.get(key) ||
      records.metadata.get(key);
    if (!record) continue;
    const row = document.createElement("div");
    row.className = "local-record-row";
    const title = document.createElement("strong");
    title.textContent = record.title || record.localName;
    row.append(title);
    for (const i of [0, 1]) {
      const button = document.createElement("button");
      button.textContent = "Load " + (i ? "B" : "A");
      button.disabled = !record.file;
      button.setAttribute(
        "aria-label",
        "Load " + title.textContent + " on deck " + (i ? "B" : "A"),
      );
      button.onclick = () => {
        selectDeck(i);
        load(decks[i], { ...record, kind: "local" }, record.file)
          .then((ok) => {
            if (ok) $("crate-dialog").close();
          })
          .catch(fail);
      };
      row.append(button);
    }
    if (record.file) {
      const preview = document.createElement("button");
      preview.textContent = "Preview";
      preview.onclick = () => {
        crateAudition.stop();
        if (localPreviewURL) URL.revokeObjectURL(localPreviewURL);
        localPreviewURL = URL.createObjectURL(record.file);
        crateAudition
          .toggle({
            id: key,
            node: "local",
            title: record.title,
            audio_url: localPreviewURL,
          })
          .catch(fail);
      };
      const remove = document.createElement("button");
      remove.textContent = "Remove cached copy";
      remove.title =
        "Removes this browser copy, not the original file or saved record marks.";
      remove.onclick = async () => {
        try {
          await records.forget(key);
          renderLocalCrate();
        } catch (error) {
          fail(error);
        }
      };
      row.append(preview, remove);
    } else {
      const hint = document.createElement("span");
      hint.textContent = "Reselect the original file with Add audio files.";
      row.append(hint);
    }
    fragment.append(row);
  }
  $("local-crate-tracks").replaceChildren(fragment);
  $("local-crate-status").textContent =
    records.active.length +
    " records · " +
    (records.storageUnavailable
      ? "available this session; browser saving unavailable. Save a complete project for a durable copy."
      : "cached in this browser; either deck can use the same record. Original files are untouched.");
}
function setupEffects() {
  const names = {
    "deck-a": "Deck A",
    "deck-b": "Deck B",
    pads: "Sample pads",
    drums: "Drums",
    "tape-0": "Tape 1",
    "tape-1": "Tape 2",
    "tape-2": "Tape 3",
    "tape-3": "Tape 4",
  };
  for (const id of MercuryEffects.IDS) {
    const row = document.createElement("div");
    row.className = "effects-send-row";
    const name = document.createElement("strong");
    name.textContent = names[id];
    row.append(name);
    for (const effect of ["delay", "reverb"]) {
      const label = document.createElement("label");
      label.textContent = effect === "delay" ? "Delay" : "Reverb";
      const input = document.createElement("input");
      input.type = "range";
      input.min = 0;
      input.max = 1;
      input.step = 0.01;
      input.value = effectsState.sends[id][effect];
      input.dataset.effectSource = id;
      input.dataset.effectKind = effect;
      input.setAttribute("aria-label", names[id] + " " + effect + " send");
      input.oninput = () => {
        effectsState.sends[id][effect] = Number(input.value);
        audio.effects?.set(effectsState);
      };
      label.append(input);
      row.append(label);
    }
    $("effects-sends").append(row);
  }
  for (const key of ["enabled", "time", "feedback", "level"])
    $("effects-" + key).oninput = () => {
      effectsState[key] =
        key === "enabled"
          ? $("effects-enabled").checked
          : Number($("effects-" + key).value);
      audio.effects?.set(effectsState);
    };
  $("effects-open").onclick = () => {
    $("effects-dialog").showModal();
    clearGestures();
  };
}
function applyEffects(value) {
  effectsState = MercuryEffects.settings(value);
  audio.effects?.set(effectsState);
  for (const key of ["time", "feedback", "level"])
    $("effects-" + key).value = effectsState[key];
  $("effects-enabled").checked = effectsState.enabled;
  for (const input of document.querySelectorAll("[data-effect-source]"))
    input.value =
      effectsState.sends[input.dataset.effectSource][input.dataset.effectKind];
}
async function buildCompleteProject(includeMusic, allowMissing = false) {
  if (studio.recording || pads.capture || recording || lab.captureTimer)
    throw Error("Stop recording or sample capture before saving a project.");
  await records.ready;
  await pads.ready;
  await studio.recovery;
  const set = JSON.parse(JSON.stringify(captureSet())),
    parts = [],
    crate = [],
    defaults = [];
  for (const [i, saved] of pendingLocalDecks) set.decks[i] = saved;
  const keys = [
    ...new Set([
      ...records.active,
      ...decks.map((d) => d.track?.localKey).filter(Boolean),
    ]),
  ];
  for (const [index, key] of keys.entries()) {
    const row =
      records.files.get(key) ||
      missingRecords.get(key) ||
      records.metadata.get(key);
    if (!row) continue;
    const name = "record-" + index;
    if (includeMusic && !row.file && !allowMissing)
      throw Error(
        "Reselect " +
          row.localName +
          " before saving with music, or uncheck Include source music.",
      );
    if (includeMusic && row.file) parts.push({ name, blob: row.file });
    crate.push({
      localKey: key,
      localName: row.localName,
      title: row.title,
      annotationKey: row.annotationKey,
      part: includeMusic && row.file ? name : null,
    });
  }
  const embedded = new Map();
  for (let i = 0; i < 2; i++) {
    const deck = decks[i];
    if (includeMusic && deck.track?.kind === "fabric") {
      const key = MercurySession.recordKey(deck.track);
      let name = embedded.get(key);
      if (!name) {
        name = "deck-audio-" + i;
        let blob = deck.sourceFile;
        if (!blob) {
          try {
            blob = await boundedFetch(deck.track.audio_url);
          } catch (error) {
            if (!allowMissing) throw error;
          }
        }
        if (blob) {
          parts.push({ name, blob });
          embedded.set(key, name);
        } else name = null;
      }
      set.decks[i].audioPart = name;
    }
  }
  if (crate.length + embedded.size > MercurySession.MAX_RECORDS)
    throw Error(
      "Keep at most 64 records in a portable project; remove unused records first.",
    );
  const noteKeys = new Set([
    ...keys,
    ...decks.map((d) => MercurySession.recordKey(d.track)).filter(Boolean),
    ...crate.map((r) => r.annotationKey).filter(Boolean),
  ]);
  for (const key of noteKeys)
    if (records.defaults.has(key))
      defaults.push({ key, marks: records.defaults.get(key) });
  const sampleRows = [];
  for (let i = 0; i < MercurySampler.PAD_COUNT; i++)
    if (pads.slots[i]) {
      const row = pads.row(i),
        left = "pad-" + i + "-left",
        right = "pad-" + i + "-right";
      parts.push(
        { name: left, blob: new Blob([row.left]) },
        { name: right, blob: new Blob([row.right]) },
      );
      sampleRows.push({
        index: i,
        title: row.title,
        rate: row.rate,
        start: row.start,
        end: row.end,
        left,
        right,
      });
    }
  parts.push({
    name: "studio",
    blob: new Blob([MercuryStudioCore.pack(studio.project())]),
  });
  const meta = {
    set,
    crate,
    defaults,
    samples: sampleRows,
    custom: JSON.parse(JSON.stringify(lab.saved)),
    midi: midi.snapshot(),
    sampleLevel: Number($("sample-level").value),
    effects: MercuryEffects.settings(effectsState),
  };
  return MercurySession.pack(meta, parts);
}
async function readCompleteProject(file) {
  const { meta, parts } = await MercurySession.unpack(file);
  if (
    meta.set?.format !== "mercury-mix-set" ||
    meta.set.version !== 1 ||
    !Array.isArray(meta.set.decks) ||
    meta.set.decks.length !== 2
  )
    throw Error("Project has invalid deck settings.");
  if (
    !Array.isArray(meta.crate) ||
    meta.crate.length > MercurySession.MAX_RECORDS ||
    !Array.isArray(meta.defaults) ||
    meta.defaults.length > 68 ||
    !Array.isArray(meta.samples) ||
    meta.samples.length > MercurySampler.PAD_COUNT ||
    !parts.has("studio")
  )
    throw Error("Invalid project components.");
  if (
    !Number.isFinite(meta.sampleLevel) ||
    meta.sampleLevel < 0 ||
    meta.sampleLevel > 1 ||
    !meta.effects ||
    typeof meta.effects !== "object"
  )
    throw Error("Invalid project mixer settings.");
  meta.effects = MercuryEffects.settings(meta.effects);
  for (const saved of meta.set.decks) {
    if (!saved || typeof saved !== "object")
      throw Error("Invalid deck settings.");
    const track = saved.track;
    if (
      track &&
      (!["local", "fabric", "demo", "starter"].includes(track.kind) ||
        (track.kind === "local" &&
          !/^local:[a-f0-9]{64}$/.test(track.localKey)) ||
        (track.kind === "demo" && ![0, 1].includes(track.demo)) ||
        (track.kind === "starter" && ![0, 1].includes(track.starter)) ||
        (track.kind === "fabric" &&
          (typeof track.node !== "string" ||
            track.node.length > 200 ||
            typeof track.id !== "string" ||
            track.id.length > 300)))
    )
      throw Error("Invalid source record.");
    if (
      saved.audioPart &&
      (!parts.has(saved.audioPart) ||
        parts.get(saved.audioPart).size > MercurySession.MAX_FILE)
    )
      throw Error("Invalid embedded source music.");
  }
  const custom = MercuryLab.collection(meta.custom),
    midiSetup = midi.validateSetup(meta.midi);
  const tape = MercuryStudioCore.unpack(
    await parts.get("studio").arrayBuffer(),
  );
  const crate = [],
    keys = new Set();
  for (const row of meta.crate) {
    if (
      !row ||
      !/^local:[a-f0-9]{64}$/.test(row.localKey) ||
      keys.has(row.localKey) ||
      typeof row.localName !== "string" ||
      row.localName.length > 200
    )
      throw Error("Invalid crate record.");
    keys.add(row.localKey);
    const blob = row.part ? parts.get(row.part) : null;
    if (row.part && !blob) throw Error("Missing source audio.");
    if (
      blob &&
      (blob.size > MercurySession.MAX_FILE ||
        "local:" + (await MercurySession.hash(blob)) !== row.localKey)
    )
      throw Error("Record fingerprint mismatch. Nothing was opened.");
    crate.push({
      ...row,
      title: String(row.title || row.localName).slice(0, 200),
      file: blob ? new File([blob], row.localName, { type: blob.type }) : null,
    });
  }
  const samples = Array(MercurySampler.PAD_COUNT).fill(null);
  for (const row of meta.samples) {
    if (
      !row ||
      !Number.isInteger(row.index) ||
      row.index < 0 ||
      row.index >= MercurySampler.PAD_COUNT ||
      samples[row.index] ||
      !Number.isInteger(row.rate) ||
      row.rate < 8000 ||
      row.rate > 192000 ||
      !parts.has(row.left) ||
      !parts.has(row.right)
    )
      throw Error("Invalid sample pad.");
    const left = new Float32Array(await parts.get(row.left).arrayBuffer()),
      right = new Float32Array(await parts.get(row.right).arrayBuffer());
    if (
      !left.length ||
      left.length !== right.length ||
      left.length > row.rate * 8 ||
      !left.every(Number.isFinite) ||
      !right.every(Number.isFinite)
    )
      throw Error("Invalid sample audio.");
    const span = MercurySampler.bounds(
      left.length / row.rate,
      row.start,
      row.end,
    );
    samples[row.index] = {
      index: row.index,
      title: String(row.title || "Sample").slice(0, 200),
      rate: row.rate,
      left,
      right,
      ...{ start: span.start, end: span.end },
    };
  }
  for (const row of meta.defaults) {
    if (!row || typeof row.key !== "string" || row.key.length > 700)
      throw Error("Invalid record marks.");
    row.marks = MercurySession.marks(row.marks);
  }
  for (const saved of meta.set.decks)
    if (saved?.audioPart && !parts.has(saved.audioPart))
      throw Error("Missing embedded deck audio.");
  return { meta, parts, crate, samples, custom, midiSetup, tape };
}
async function openCompleteProject(file, recovering = false) {
  if (projectBusy) return;
  if (
    studio.recording ||
    studio.busy ||
    pads.capture ||
    recording ||
    lab.captureTimer
  )
    throw Error("Stop recording before opening another project.");
  projectBusy = true;
  setProjectBusy(true);
  $("project-status").textContent = "Checking project and audio checksums…";
  try {
    const parsed = await readCompleteProject(file);
    $("project-status").textContent =
      "Saving the current workspace for recovery…";
    const previous = await buildCompleteProject(true, true);
    try {
      await records.write("recovery", { key: "previous", file: previous });
    } catch {
      download(previous, "Previous Mercury Mix project.mixproj");
      $("project-status").textContent =
        "Browser recovery unavailable; the previous project was downloaded before opening.";
    }
    await audio.ensure();
    await studio.ensure();
    await studio.stop();
    clearGestures();
    pads.stop();
    crateAudition.stop();
    pendingLocalDecks.clear();
    const { meta, parts, crate, samples, custom, midiSetup, tape } = parsed;
    const warnings = [];
    missingRecords = new Map();
    records.active = [];
    records.files = new Map();
    records.metadata = new Map(crate.map((row) => [row.localKey, row]));
    for (const row of crate) {
      if (!row.file)
        row.file = (await records.cached(row.localKey))?.file || null;
      if (row.file) {
        records.files.set(row.localKey, row);
        try {
          await records.write("files", row);
        } catch {
          warnings.push("Some music is available for this session only.");
        }
      } else if (!records.files.has(row.localKey))
        missingRecords.set(row.localKey, row);
      records.active.push(row.localKey);
    }
    for (const row of meta.defaults)
      if (!records.defaults.has(row.key)) {
        const clean = MercurySession.marks(row.marks);
        records.defaults.set(row.key, clean);
        try {
          await records.write("marks", { key: row.key, marks: clean });
        } catch {
          warnings.push("Record defaults are session-only.");
        }
      }
    for (let i = 0; i < 2; i++) {
      const saved = meta.set.decks[i];
      if (saved?.audioPart) {
        const blob = parts.get(saved.audioPart),
          file = new File([blob], saved.track?.title || "Project audio", {
            type: blob.type,
          });
        const localKey = "local:" + (await MercurySession.hash(file)),
          row = {
            localKey,
            localName: file.name,
            title: String(saved.track?.title || file.name),
            file,
            annotationKey: MercurySession.recordKey(saved.track),
          };
        records.files.set(localKey, row);
        if (!records.active.includes(localKey)) records.active.push(localKey);
        try {
          await records.write("files", row);
        } catch {
          warnings.push("Embedded music is session-only.");
        }
        saved.track = { ...row, kind: "local" };
        delete saved.track.file;
      }
    }
    try {
      await records.persistActive();
    } catch {
      warnings.push("This project’s crate selection is session-only.");
    }
    pads.slots = samples;
    for (let i = 0; i < MercurySampler.PAD_COUNT; i++) {
      try {
        await pads.store(i, samples[i]);
      } catch {
        warnings.push("Sample recovery storage unavailable.");
      }
    }
    pads.render();
    $("sample-level").value = D.clamp(meta.sampleLevel, 0, 1);
    if (pads.bus) pads.bus.gain.value = Number($("sample-level").value);
    lab.saved = custom;
    lab.persist();
    lab.pick(custom[0]?.id || "baby");
    lab.render();
    midi.applySetup(midiSetup);
    applyEffects(meta.effects);
    await studio.applyProject(tape);
    studio.cacheSoon();
    await openSet(new Blob([JSON.stringify(meta.set)]));
    renderLocalCrate();
    $("project-status").textContent =
      (recovering ? "Previous project restored." : "Complete project opened.") +
      (pendingLocalDecks.size
        ? " Reselect missing original files with Add audio files; saved cues will be applied after matching."
        : "") +
      (warnings.length
        ? " " + [...new Set(warnings)].join(" ")
        : " All project components restored.");
  } finally {
    projectBusy = false;
    setProjectBusy(false);
  }
}
function setProjectBusy(value) {
  $("project-dialog").querySelector("form button").disabled = value;
  for (const id of ["project-save", "project-file", "project-recover"])
    $(id).disabled = value;
}
function initWorkspace() {
  records.ready.then(renderLocalCrate);
  $("record-note").oninput = () => {
    decks[selected].recordNote = $("record-note").value;
  };
  $("save-record-marks").onclick = async () => {
    try {
      const deck = decks[selected];
      await records.remember(
        MercurySession.recordKey(deck.track),
        recordMarks(deck),
      );
      $("record-marks-status").textContent =
        "Saved these four marks, sound lengths, release, pace, human feel and notes as this record’s defaults. Other projects are unchanged.";
    } catch (error) {
      fail(error);
    }
  };
  $("reset-record-marks").onclick = () => {
    const deck = decks[selected];
    if (!deck.track) return;
    applyRecordMarks(
      deck,
      records.defaults.get(MercurySession.recordKey(deck.track)) || {},
    );
    $("record-marks-status").textContent =
      "Restored this record’s saved marks for this project.";
  };
  setupEffects();
  $("project-dialog").addEventListener("cancel", (event) => {
    if (projectBusy) event.preventDefault();
  });
  $("project-open-dialog").onclick = () => {
    $("project-dialog").showModal();
    clearGestures();
  };
  $("project-save").onclick = async () => {
    if (projectBusy) return;
    projectBusy = true;
    setProjectBusy(true);
    $("project-status").textContent = "Collecting project audio and settings…";
    try {
      const blob = await buildCompleteProject(
        $("project-include-audio").checked,
      );
      download(blob, "Mercury Mix project.mixproj");
      $("project-status").textContent =
        "Complete project saved · " +
        (blob.size / 1024 / 1024).toFixed(1) +
        " MB. Includes pads, custom moves, MIDI, effects and Tape.";
    } catch (error) {
      $("project-status").textContent = error.message;
    } finally {
      projectBusy = false;
      setProjectBusy(false);
    }
  };
  $("project-file").onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file)
      try {
        await openCompleteProject(file);
      } catch (error) {
        $("project-status").textContent = error.message;
      }
  };
  $("project-recover").onclick = async () => {
    try {
      const file = await records.previous();
      if (!file)
        throw Error(
          "No previous complete project is stored in this browser yet.",
        );
      await openCompleteProject(file, true);
    } catch (error) {
      $("project-status").textContent = error.message;
    }
  };
}
initWorkspace();

function setupQuickStart() {
  const key = "mercury.mix.quick-start.v1",
    panel = $("quick-start"),
    opener = $("quick-start-open");
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(key) === "dismissed";
  } catch {}
  const show = (visible, focus = false) => {
    panel.hidden = !visible;
    opener.setAttribute("aria-expanded", String(visible));
    if (focus) {
      panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      $("quick-start-dismiss").focus({ preventScroll: true });
    }
  };
  const dismiss = () => {
    const hadFocus = panel.contains(document.activeElement);
    show(false);
    try {
      localStorage.setItem(key, "dismissed");
    } catch {}
    if (hadFocus) opener.focus({ preventScroll: true });
  };
  opener.onclick = () => {
    if (panel.hidden) show(true, true);
    else dismiss();
  };
  $("quick-start-dismiss").onclick = dismiss;
  $("quick-start-music").onclick = () => {
    show(false);
    openCrate();
  };
  $("quick-start-scratch").onclick = () => {
    show(false);
    studio.show("mix");
    $("moves-shortcut").click();
  };
  $("quick-start-midi").onclick = () => {
    show(false);
    $("midi-open").click();
  };
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  });
  // Returning Fabric users get the same help on demand, without a new interruption.
  show(STANDALONE && !dismissed);
}
setupQuickStart();

refreshLibrary();
requestAnimationFrame(animate);
