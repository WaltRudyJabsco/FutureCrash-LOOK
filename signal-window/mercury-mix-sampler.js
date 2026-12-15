/* Sixteen browser-local pads. Microphone input is explicitly connected, never monitored.
 * IndexedDB keeps samples out of the set JSON and avoids reloading the library. */
(function (root) {
  "use strict";
  const PAD_KEYS = Object.freeze(["e", "r", "t", "y", "u", "i", "o", "p"]);
  const PAD_COUNT = 16,
    MAX_SECONDS = 8;
  class MercurySampler {
    constructor({
      ensure,
      context,
      selected,
      decks,
      output,
      status,
      onRender,
      onBus,
    }) {
      Object.assign(this, { ensure, context, selected, decks, output, status });
      this.onRender = onRender;
      this.onBus = onBus;
      this.slots = Array.from({ length: PAD_COUNT }, () => null);
      this.buttons = [];
      this.down = new Set();
      this.midiDown = new Map();
      this.capture = null;
      this.erase = false;
      this.serial = 0;
      this.bus = null;
      for (let i = 0; i < PAD_COUNT; i++) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.sample = String(i);
        button.onpointerdown = (event) => {
          if (event.button !== 0) return;
          button.setPointerCapture(event.pointerId);
          this.press(i, event.shiftKey);
        };
        button.onpointerup = () => this.release(i);
        button.onpointercancel = () => this.release(i);
        button.onlostpointercapture = () => this.release(i);
        button.onkeydown = (event) => {
          if (["Enter", " "].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) this.press(i, event.shiftKey);
          }
        };
        button.onkeyup = (event) => {
          if (["Enter", " "].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            this.release(i);
          }
        };
        button.onclick = (event) => {
          if (event.detail === 0) {
            this.press(i, event.shiftKey);
            this.release(i);
          }
        };
        document.getElementById("sample-pads").append(button);
        this.buttons.push(button);
      }
      document.getElementById("sample-level").oninput = () => {
        if (this.bus)
          this.bus.gain.setTargetAtTime(
            Number(document.getElementById("sample-level").value),
            this.bus.context.currentTime,
            0.01,
          );
      };
      document.getElementById("erase-sample").onclick = () => {
        this.erase = !this.erase;
        document
          .getElementById("erase-sample")
          .setAttribute("aria-pressed", String(this.erase));
      };
      document.getElementById("stop-samples").onclick = () => this.stop();
      this.render();
      this.ready = this.restore().then(() => {
        this.restored = true;
      });
      const picker = document.getElementById("sample-trim-pad");
      picker.onchange = () => this.renderTrim();
      for (const edge of ["start", "end"]) {
        document.getElementById("sample-trim-" + edge).oninput = (event) => {
          const slot = this.slots[Number(picker.value)];
          if (!slot) return;
          const duration = this.duration(slot);
          const bounds = MercurySampler.bounds(duration, slot.start, slot.end);
          const value = Number(event.target.value);
          slot.start =
            edge === "start"
              ? Math.min(value, bounds.end - 0.01)
              : bounds.start;
          slot.end =
            edge === "end" ? Math.max(value, slot.start + 0.01) : bounds.end;
          this.renderTrim();
          this.render();
        };
        document.getElementById("sample-trim-" + edge).onchange = () => {
          const index = Number(picker.value),
            slot = this.slots[index];
          if (slot)
            this.store(index, this.row(index)).catch(() =>
              this.status(
                "Trim changed for this session; local saving failed.",
                true,
              ),
            );
        };
      }
      const loadPad = document.getElementById("sample-load-pad");
      for (let i = 0; i < PAD_COUNT; i++) {
        for (const picker of [
          loadPad,
          document.getElementById("sample-trim-pad"),
        ]) {
          if ([...picker.options].some((o) => Number(o.value) === i)) continue;
          const option = document.createElement("option");
          option.value = i;
          option.textContent = "Pad " + (i + 1);
          picker.append(option);
        }
      }
      document.getElementById("sample-load-file").onchange = async (event) => {
        const index = Number(loadPad.value),
          file = event.target.files[0];
        try {
          if (file) await this.loadFile(index, file);
        } catch (error) {
          this.status(error.message, true);
        } finally {
          event.target.value = "";
        }
      };
      document.getElementById("sample-mic-connect").onclick = () =>
        this.connectMic().catch((error) => this.status(error.message, true));
      document.getElementById("sample-mic-input").onchange = () => {
        this.disconnectMic();
        this.status("Input changed. Connect microphone when ready.");
      };
      document.getElementById("sample-source").onchange = () => {
        if (this.capture) this.cancelCapture();
      };
      window.addEventListener("pagehide", () => this.disconnectMic());
      document.getElementById("sample-audition").onclick = () =>
        this.trigger(Number(picker.value)).catch((error) =>
          this.status(error.message, true),
        );
    }
    cancelCapture() {
      if (!this.capture) return;
      this.capture.deck?.nodes?.source.port.postMessage({
        type: "capture-cancel",
      });
      this.capture = null;
      this.down.clear();
      this.render();
    }
    async connectMic() {
      if (this.micDeck) return this.disconnectMic();
      if (this.micConnecting) return;
      this.micConnecting = true;
      const epoch = this.micEpoch || 0;
      let stream;
      try {
        const ctx = await this.ensure();
        if (!navigator.mediaDevices?.getUserMedia)
          throw Error(
            "Microphone requires HTTPS or localhost and browser permission.",
          );
        const id = document.getElementById("sample-mic-input").value;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            ...(id ? { deviceId: { exact: id } } : {}),
          },
        });
        if (epoch !== (this.micEpoch || 0)) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const input = ctx.createMediaStreamSource(stream);
        const node = new AudioWorkletNode(ctx, "mercury-deck", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { captureInput: true },
        });
        const muted = ctx.createGain();
        muted.gain.value = 0;
        input.connect(node);
        node.connect(muted);
        muted.connect(ctx.destination);
        const deck = {
          track: { title: "Microphone" },
          nodes: { source: node },
        };
        this.micDeck = deck;
        this.mic = { stream, input, node, muted };
        node.port.onmessage = ({ data }) => this.receive(deck, data);
        stream
          .getAudioTracks()
          .forEach((track) => (track.onended = () => this.disconnectMic()));
        document.getElementById("sample-source").value = "mic";
        document.getElementById("sample-mic-connect").textContent =
          "Disconnect microphone";
        this.status(
          "Microphone connected, monitoring off. Hold an empty pad to record, release to keep; eight seconds maximum.",
        );
        try {
          const picker = document.getElementById("sample-mic-input");
          for (const device of await navigator.mediaDevices.enumerateDevices()) {
            if (
              device.kind !== "audioinput" ||
              [...picker.options].some((o) => o.value === device.deviceId)
            )
              continue;
            const option = document.createElement("option");
            option.value = device.deviceId;
            option.textContent = device.label || "Audio input";
            picker.append(option);
          }
        } catch {
          /* Device labels are optional; recording is already available. */
        }
      } catch (error) {
        stream?.getTracks().forEach((t) => t.stop());
        this.disconnectMic();
        throw error;
      } finally {
        this.micConnecting = false;
      }
    }
    disconnectMic() {
      this.micEpoch = (this.micEpoch || 0) + 1;
      if (this.capture?.deck === this.micDeck) this.cancelCapture();
      const mic = this.mic;
      this.mic = null;
      this.micDeck = null;
      if (mic) {
        mic.stream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        mic.input.disconnect();
        mic.node.disconnect();
        mic.muted.disconnect();
        mic.node.port.close();
      }
      const button = document.getElementById("sample-mic-connect");
      if (button) button.textContent = "Connect microphone";
    }
    async loadFile(index, file) {
      await this.ready;
      if (!Number.isInteger(index) || index < 0 || index >= PAD_COUNT)
        throw Error("Choose a sample pad.");
      if (this.slots[index] || this.capture?.index === index)
        throw Error("Erase that pad before loading a replacement.");
      if (file.size > 48 * 1024 * 1024)
        throw Error("Choose an audio file smaller than 48 MB.");
      const ctx = await this.ensure();
      const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
      const frames = Math.min(
        decoded.length,
        Math.floor(decoded.sampleRate * MAX_SECONDS),
      );
      if (!frames) throw Error("This audio file is empty.");
      if (this.slots[index] || this.capture?.index === index)
        throw Error("Pad changed while the file loaded. Choose an empty pad.");
      const row = {
        index,
        title: file.name.slice(0, 200),
        rate: decoded.sampleRate,
        left: decoded.getChannelData(0).slice(0, frames),
        right: decoded
          .getChannelData(decoded.numberOfChannels > 1 ? 1 : 0)
          .slice(0, frames),
      };
      this.slots[index] = row;
      this.prepare(row, ctx);
      document.getElementById("sample-trim-pad").value = index;
      this.render();
      try {
        await this.store(index, this.row(index));
        this.status(
          "Loaded pad " +
            (index + 1) +
            (decoded.duration > MAX_SECONDS
              ? " · first eight seconds; use Trim to refine."
              : "."),
        );
      } catch {
        this.status(
          "Sample loaded for this session; browser saving failed.",
          true,
        );
      }
    }
    async database() {
      if (!this.dbPromise)
        this.dbPromise = new Promise((resolve, reject) => {
          if (!root.indexedDB)
            return reject(Error("Local sample storage unavailable"));
          const request = indexedDB.open("mercury-mix-pads", 1);
          request.onupgradeneeded = () =>
            request.result.createObjectStore("pads");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      return this.dbPromise;
    }
    async store(index, value) {
      const db = await this.database();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("pads", "readwrite");
        if (value) transaction.objectStore("pads").put(value, index);
        else transaction.objectStore("pads").delete(index);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    }
    async restore() {
      try {
        const db = await this.database();
        const rows = await new Promise((resolve, reject) => {
          const request = db.transaction("pads").objectStore("pads").getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        for (const row of rows) {
          if (
            Number.isInteger(row.index) &&
            row.index >= 0 &&
            row.index < PAD_COUNT &&
            row.left instanceof Float32Array &&
            row.right instanceof Float32Array &&
            row.rate >= 8000 &&
            row.rate <= 192000 &&
            row.left.length === row.right.length &&
            row.left.length > 0 &&
            row.left.length <= row.rate * MAX_SECONDS &&
            row.left.every(Number.isFinite) &&
            row.right.every(Number.isFinite)
          )
            this.slots[row.index] = {
              ...row,
              title: String(row.title || "Sample").slice(0, 200),
            };
        }
        this.render();
      } catch {
        document.getElementById("sample-status").textContent =
          "Local storage unavailable; pads will last for this session.";
      }
    }
    duration(slot) {
      return slot.buffer?.duration || slot.left.length / slot.rate;
    }
    prepare(slot, ctx) {
      if (!slot.buffer) {
        slot.buffer = ctx.createBuffer(2, slot.left.length, slot.rate);
        slot.buffer.copyToChannel(slot.left, 0);
        slot.buffer.copyToChannel(slot.right, 1);
        delete slot.left;
        delete slot.right;
      }
    }
    row(index) {
      const slot = this.slots[index];
      return {
        index,
        title: slot.title,
        rate: slot.rate,
        start: slot.start,
        end: slot.end,
        left: slot.buffer ? slot.buffer.getChannelData(0) : slot.left,
        right: slot.buffer ? slot.buffer.getChannelData(1) : slot.right,
      };
    }
    renderTrim() {
      const slot =
        this.slots[Number(document.getElementById("sample-trim-pad").value)];
      const duration = slot ? this.duration(slot) : 0;
      const bounds = MercurySampler.bounds(duration, slot?.start, slot?.end);
      for (const edge of ["start", "end"]) {
        const input = document.getElementById("sample-trim-" + edge);
        input.disabled = !slot;
        input.max = duration;
        input.value = bounds[edge];
        document.getElementById("sample-trim-" + edge + "-value").textContent =
          bounds[edge].toFixed(2) + "s";
      }
      document.getElementById("sample-audition").disabled = !slot;
    }
    paintSoon() {
      if (this.paintPending) return;
      this.paintPending = true;
      requestAnimationFrame(() => {
        this.paintPending = false;
        this.render();
      });
    }
    render() {
      this.buttons.forEach((button, i) => {
        const slot = this.slots[i],
          recording = this.capture?.index === i;
        button.replaceChildren();
        for (const [tag, text] of [
          [
            "b",
            String(i + 1) +
              " · " +
              (PAD_KEYS[i]?.toUpperCase() || "MIDI / touch"),
          ],
          ["span", recording ? "Recording…" : slot?.title || "Hold to sample"],
          [
            "small",
            recording
              ? "Release to keep"
              : slot
                ? (
                    MercurySampler.bounds(
                      this.duration(slot),
                      slot.start,
                      slot.end,
                    ).end -
                    MercurySampler.bounds(
                      this.duration(slot),
                      slot.start,
                      slot.end,
                    ).start
                  ).toFixed(1) + "s"
                : "Empty",
          ],
        ]) {
          const element = document.createElement(tag);
          element.textContent = text;
          button.append(element);
        }
        if (PAD_KEYS[i])
          button.setAttribute("aria-keyshortcuts", PAD_KEYS[i].toUpperCase());
        button.title =
          (PAD_KEYS[i]?.toUpperCase() || "MIDI / touch") +
          " · trigger sample " +
          (i + 1);
        button.classList.toggle("loaded", !!slot);
        button.classList.toggle("capturing", recording);
        button.classList.toggle("playing", !!slot?.voice);
        button.setAttribute(
          "aria-label",
          "Sample pad " +
            (i + 1) +
            " (" +
            (PAD_KEYS[i]?.toUpperCase() || "MIDI / touch") +
            ")" +
            ": " +
            (recording ? "recording" : slot?.title || "empty; hold to sample"),
        );
      });
      this.renderTrim();
      this.onRender?.();
    }
    async trigger(index, intensity = 1) {
      if (!this.restored) await this.ready;
      if (!Number.isInteger(index) || index < 0 || index >= PAD_COUNT) return;
      if (!this.slots[index]) {
        document.getElementById("sample-status").textContent =
          "Pad " +
          (index + 1) +
          " is empty. Hold it with the pointer while a deck plays to capture a sample.";
        return;
      }
      await this.play(index, intensity);
    }
    async midiPress(index, token, intensity = 1) {
      if (!Number.isInteger(index) || index < 0 || index >= PAD_COUNT) return;
      if (this.restored && this.slots[index])
        return this.trigger(index, intensity);
      if (this.midiDown.has(token)) return;
      this.midiDown.set(token, index);
      if (!this.restored) await this.ready;
      // A release/disconnect while storage opens must not start a late capture.
      if (this.midiDown.get(token) !== index) return;
      if (this.slots[index]) {
        this.midiDown.delete(token);
        return this.trigger(index, intensity);
      }
      return this.press(index, false, false, token, intensity);
    }
    midiRelease(token, cancel = false) {
      const index = this.midiDown.get(token);
      if (index === undefined) return;
      this.midiDown.delete(token);
      if ([...this.midiDown.values()].includes(index)) return;
      if (this.capture?.index === index && this.capture.midiToken !== token)
        return;
      if (cancel && this.capture?.index === index) {
        this.capture.deck?.nodes?.source.port.postMessage({
          type: "capture-cancel",
        });
        this.capture = null;
        this.down.delete(index);
        this.render();
        document.getElementById("sample-status").textContent =
          "MIDI capture cancelled; pad remains empty.";
      } else this.release(index);
    }
    async press(
      index,
      clear = false,
      allowErase = true,
      midiToken = null,
      intensity = 1,
    ) {
      this.down.add(index);
      await this.ready;
      if (midiToken && !this.midiDown.has(midiToken)) {
        this.down.delete(index);
        return;
      }
      if (clear || (allowErase && this.erase)) {
        this.erase = false;
        document
          .getElementById("erase-sample")
          .setAttribute("aria-pressed", "false");
        await this.clear(index);
        return;
      }
      if (this.slots[index]) {
        try {
          await this.play(index, intensity);
        } catch (error) {
          this.status(error.message, true);
        }
        return;
      }
      if (this.capture) {
        this.status("Finish the current sample first.");
        return;
      }
      const source = document.getElementById("sample-source").value;
      const deck =
        source === "mic"
          ? this.micDeck
          : this.decks[
              source === "a" ? 0 : source === "b" ? 1 : this.selected()
            ];
      if (!deck?.track) {
        this.status(
          source === "mic"
            ? "Connect microphone before sampling."
            : "Load and play the source deck before sampling.",
        );
        return;
      }
      const current = {
        index,
        token: ++this.serial,
        deck,
        released: !this.down.has(index),
        title: deck.track.title,
        midiToken,
      };
      this.capture = current;
      this.render();
      try {
        await this.ensure();
        if (this.capture !== current) return;
        deck.nodes.source.port.postMessage({
          type: "capture-start",
          token: current.token,
        });
        if (current.released)
          deck.nodes.source.port.postMessage({
            type: "capture-stop",
            token: current.token,
          });
        document.getElementById("sample-status").textContent =
          "Recording " +
          (deck === this.micDeck
            ? "microphone"
            : "deck " + (deck.index ? "B" : "A")) +
          " to pad " +
          (index + 1) +
          " · release to keep · 8s maximum";
      } catch (error) {
        this.capture = null;
        this.render();
        this.status(error.message, true);
      }
    }
    release(index) {
      this.down.delete(index);
      if (this.capture?.index !== index) return;
      this.capture.released = true;
      this.capture.deck?.nodes?.source.port.postMessage({
        type: "capture-stop",
        token: this.capture.token,
      });
    }
    async receive(deck, data) {
      if (
        data.type !== "capture-complete" ||
        this.capture?.token !== data.token ||
        this.capture.deck !== deck
      )
        return;
      const current = this.capture;
      this.capture = null;
      if (data.frames < 1 || data.peak < 0.0001) {
        this.render();
        document.getElementById("sample-status").textContent =
          "No sound captured. Check the selected input, then hold an empty pad.";
        return;
      }
      const row = {
        index: current.index,
        title: current.title,
        rate: data.rate,
        left: data.left.slice(0, data.frames),
        right: data.right.slice(0, data.frames),
      };
      this.slots[current.index] = row;
      const ctx = this.context?.();
      if (ctx) this.prepare(row, ctx);
      document.getElementById("sample-trim-pad").value = String(current.index);
      this.render();
      document.getElementById("sample-status").textContent =
        "Pad " +
        (current.index + 1) +
        " ready · " +
        (data.frames / data.rate).toFixed(1) +
        "s · Shift-click to clear";
      try {
        await this.store(current.index, this.row(current.index));
      } catch {
        document.getElementById("sample-status").textContent =
          "Sample ready for this session; local saving failed.";
      }
    }
    async play(index, intensity = 1) {
      // An active instrument starts sound before any UI work or promise wait.
      let ctx = this.context?.();
      if (!ctx || ctx.state !== "running") ctx = await this.ensure();
      const slot = this.slots[index];
      if (!slot) return;
      if (!this.bus) {
        this.bus = ctx.createGain();
        this.bus.gain.value = Number(
          document.getElementById("sample-level").value,
        );
        this.bus.connect(this.output());
        this.onBus?.(this.bus);
      }
      this.prepare(slot, ctx);
      slot.voice?.stop();
      const voice = ctx.createBufferSource();
      voice.buffer = slot.buffer;
      const gain = ctx.createGain();
      gain.gain.value = Number.isFinite(intensity)
        ? Math.max(0, Math.min(1, intensity))
        : 1;
      voice.connect(gain);
      gain.connect(this.bus);
      slot.voice = voice;
      voice.onended = () => {
        voice.disconnect();
        gain.disconnect();
        if (slot.voice === voice) {
          slot.voice = null;
          this.paintSoon();
        }
      };
      const bounds = MercurySampler.bounds(
        this.duration(slot),
        slot.start,
        slot.end,
      );
      voice.start(0, bounds.start, bounds.end - bounds.start);
      this.paintSoon();
    }
    async clear(index) {
      if (this.capture?.index === index) {
        this.capture.deck?.nodes?.source.port.postMessage({
          type: "capture-cancel",
        });
        this.capture = null;
      }
      this.slots[index]?.voice?.stop();
      this.slots[index] = null;
      this.render();
      try {
        await this.store(index, null);
      } catch {
        this.status(
          "Pad cleared for this session; local storage could not be updated.",
          true,
        );
      }
    }
    stop() {
      for (const token of this.midiDown.keys()) this.midiRelease(token, true);
      this.down.clear();
      if (this.capture) this.release(this.capture.index);
      this.slots.forEach((slot) => slot?.voice?.stop());
    }
  }
  MercurySampler.bounds = (duration, start, end) => {
    const limit = Math.max(0, Number.isFinite(duration) ? duration : 0);
    const minimum = Math.min(0.01, limit);
    start = Math.max(
      0,
      Math.min(Number.isFinite(start) ? start : 0, limit - minimum),
    );
    end = Math.max(
      start + minimum,
      Math.min(Number.isFinite(end) ? end : limit, limit),
    );
    return { start, end };
  };
  MercurySampler.PAD_COUNT = PAD_COUNT;
  MercurySampler.keys = PAD_KEYS;
  MercurySampler.keyIndex = (key, shift = false) => {
    key = String(key).toLowerCase();
    return shift && (key === "r" || key === "t") ? -1 : PAD_KEYS.indexOf(key);
  };
  root.MercurySampler = MercurySampler;
})(globalThis);
