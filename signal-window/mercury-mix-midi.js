/* MIDI is opt-in input only: no device messages, SysEx, or polling. */
(function (root) {
  "use strict";
  const STORAGE = "mercury-mix-midi-v1",
    MAX_BINDINGS = 64,
    MAX_PROFILES = 8,
    MAX_BANKS = 16,
    MAX_SETUP_BYTES = 2 * 1024 * 1024;
  function decode(data) {
    if (!data || data.length < 3) return null;
    const status = data[0],
      a = data[1],
      b = data[2];
    if (
      !Number.isInteger(status) ||
      status < 128 ||
      status > 239 ||
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a < 0 ||
      a > 127 ||
      b < 0 ||
      b > 127
    )
      return null;
    const kind = status & 240,
      channel = status & 15;
    if (kind === 144 || kind === 128)
      return {
        type: kind === 128 || b === 0 ? "off" : "note",
        channel,
        number: a,
        value: b,
      };
    if (kind === 176) return { type: "cc", channel, number: a, value: b };
    return null;
  }
  // Sensitivity changes the response to the player's hit, never human variation.
  function strength(value, sensitivity = 0.75) {
    const hit = Number.isFinite(value)
      ? Math.max(1, Math.min(127, value)) / 127
      : 1;
    const amount = Number.isFinite(sensitivity)
      ? Math.max(0, Math.min(1, sensitivity))
      : 0.75;
    return 1 - amount * (1 - hit);
  }
  function validBinding(row, actions) {
    return (
      row &&
      ["note", "cc"].includes(row.type) &&
      Number.isInteger(row.channel) &&
      row.channel >= 0 &&
      row.channel < 16 &&
      Number.isInteger(row.number) &&
      row.number >= 0 &&
      row.number < 128 &&
      actions.has(row.action) &&
      (row.label === undefined ||
        (typeof row.label === "string" && row.label.length <= 40)) &&
      (row.action === "fader") === (row.type === "cc")
    );
  }
  class MercuryMidi {
    constructor(api) {
      this.api = api;
      this.$ = (id) => document.getElementById(id);
      this.access = null;
      this.port = null;
      this.learning = null;
      this.held = new Map();
      this.profiles = Object.create(null);
      this.bindings = [];
      this.epoch = 0;
      this.actions = new Set(api.actions.map((a) => a.id));
      try {
        const raw = localStorage.getItem(STORAGE) || "{}";
        if (raw.length > 65536) throw Error("MIDI settings too large");
        const data = JSON.parse(raw);
        if (data && typeof data === "object" && !Array.isArray(data))
          for (const key of Object.keys(data).slice(0, MAX_PROFILES)) {
            if (key.length <= 200 && Array.isArray(data[key]))
              this.profiles[key] = data[key]
                .slice(0, MAX_BINDINGS)
                .filter((row) => validBinding(row, this.actions));
          }
      } catch {}
      for (const action of api.actions) {
        const option = document.createElement("option");
        option.value = action.id;
        option.textContent = action.name;
        this.$("midi-action").append(option);
      }
      this.$("midi-open").onclick = () => this.$("midi-dialog").showModal();
      this.$("midi-enable").onclick = () => this.enable();
      this.$("midi-disable").onclick = () => this.disable();
      this.$("midi-input").onchange = (event) =>
        this.select(event.target.value);
      this.$("midi-learn").onclick = () => {
        if (!this.port)
          return this.message("Enable MIDI and choose an input first.");
        this.panic();
        this.learning = this.$("midi-action").value;
        this.message(
          this.learning === "fader"
            ? "Learning: move a MIDI knob or fader."
            : "Learning: hit the controller pad or key.",
        );
      };
      this.$("midi-cancel").onclick = () => {
        this.learning = null;
        this.message("Learn cancelled.");
      };
      this.$("midi-forget").onclick = () => {
        this.panic();
        this.bindings = this.bindings.filter(
          (row) => row.action !== this.$("midi-action").value,
        );
        this.persist();
        this.render();
      };
      this.$("midi-hold").onchange = () => {
        this.panic();
        this.persistBanks();
      };
      this.sensitivity = 0.75;
      try {
        const saved = JSON.parse(
          localStorage.getItem(STORAGE + "-velocity") || "null",
        );
        if (Number.isFinite(saved))
          this.sensitivity = Math.max(0, Math.min(1, saved));
      } catch {}
      const sensitivity = this.$("midi-sensitivity"),
        display = this.$("midi-sensitivity-value");
      const showSensitivity = () => {
        display.textContent = this.sensitivity
          ? Math.round(this.sensitivity * 100) + "%"
          : "Off · fixed strength";
      };
      sensitivity.value = this.sensitivity * 100;
      showSensitivity();
      sensitivity.oninput = () => {
        this.sensitivity = Math.max(
          0,
          Math.min(1, Number(sensitivity.value) / 100 || 0),
        );
        showSensitivity();
        try {
          localStorage.setItem(
            STORAGE + "-velocity",
            JSON.stringify(this.sensitivity),
          );
        } catch {
          this.message(
            "Velocity changed for this session; local saving unavailable.",
          );
        }
        this.persistBanks();
      };
      this.$("midi-export").onclick = () => {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(this.snapshot(), null, 2)], {
            type: "application/json",
          }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "Mercury MIDI setup.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      };
      this.$("midi-import").onchange = async (event) => {
        try {
          const file = event.target.files[0];
          if (!file) return;
          if (file.size > MAX_SETUP_BYTES)
            throw Error("MIDI setup is too large.");
          this.applySetup(JSON.parse(await file.text()));
          this.message(
            "MIDI setup imported. Hardware access remains unchanged.",
          );
        } catch (error) {
          this.message(error.message);
        } finally {
          event.target.value = "";
        }
      };
      this.$("midi-use-profile").onclick = () => {
        if (!this.profile)
          return this.message("Enable MIDI and select a controller first.");
        const source = this.$("midi-profile").value;
        if (!this.profiles[source])
          return this.message("Choose a saved profile first.");
        this.panic();
        this.bindings = this.profiles[source].map((r) => ({ ...r }));
        this.persist();
        this.render();
        this.message(
          "Saved profile applied to this controller. Check the incoming channel and note against each mapping.",
        );
      };
      this.$("midi-dialog").addEventListener("close", () => {
        this.learning = null;
      });
      window.addEventListener("blur", () => this.panic());
      window.addEventListener("pagehide", () => this.disable());
      this.banks = [
        { id: "default", name: "Default", profiles: this.profiles },
      ];
      this.activeBank = "default";
      try {
        const raw = localStorage.getItem(STORAGE + "-banks");
        if (raw && raw.length <= MAX_SETUP_BYTES)
          this.applySetup(JSON.parse(raw));
      } catch {
        /* Legacy controller profiles remain usable if bank storage is unavailable. */
      }
      this.$("midi-bank-main").onchange = (event) =>
        this.switchBank(event.target.value);
      this.$("midi-bank-next").onclick = () => {
        const index = this.banks.findIndex((b) => b.id === this.activeBank);
        this.switchBank(this.banks[(index + 1) % this.banks.length].id);
      };
      this.$("midi-bank-new").onclick = () => this.addBank(false);
      this.$("midi-bank-copy").onclick = () => this.addBank(true);
      this.$("midi-bank-rename").onclick = () => {
        const name = this.$("midi-bank-name").value.trim().slice(0, 40);
        if (!name) return this.message("Enter a bank name first.");
        this.banks.find((b) => b.id === this.activeBank).name = name;
        this.persistBanks();
        this.render();
      };
      this.$("midi-bank-delete").onclick = () => {
        if (this.banks.length < 2)
          return this.message("Keep at least one mapping bank.");
        const removed = this.activeBank;
        this.switchBank(this.banks.find((b) => b.id !== removed).id);
        this.banks = this.banks.filter((b) => b.id !== removed);
        this.persistBanks();
        this.render();
      };
      this.render();
    }
    persistBanks() {
      if (!this.banks) return;
      try {
        localStorage.setItem(
          STORAGE + "-banks",
          JSON.stringify(this.snapshot()),
        );
      } catch {
        this.message(
          "Banks work for this session; browser saving failed. Export MIDI setup for a backup.",
        );
      }
    }
    addBank(copy) {
      if (this.banks.length >= MAX_BANKS)
        return this.message(
          "Keep at most 16 mapping banks; export a backup before removing one.",
        );
      const name =
        this.$("midi-bank-name").value.trim().slice(0, 40) ||
        (copy
          ? "Copy of " + this.banks.find((b) => b.id === this.activeBank).name
          : "New bank");
      let id = "bank-" + Date.now().toString(36);
      while (this.banks.some((b) => b.id === id)) id += "x";
      this.banks.push({
        id,
        name: name.slice(0, 40),
        profiles: copy
          ? JSON.parse(JSON.stringify(this.profiles))
          : Object.create(null),
      });
      this.switchBank(id);
    }
    switchBank(id) {
      const bank = this.banks?.find((b) => b.id === id);
      if (!bank) return;
      this.panic();
      this.learning = null;
      this.activeBank = id;
      this.profiles = bank.profiles;
      this.bindings = (this.profiles[this.profile] || []).map((row) => ({
        ...row,
      }));
      this.persistBanks();
      this.render();
      this.message(
        "MIDI bank: " +
          bank.name +
          ". Held notes released; main playback continues.",
      );
    }
    message(text) {
      this.$("midi-status").textContent = text;
    }
    async enable() {
      if (this.access) return;
      if (!root.isSecureContext || !navigator.requestMIDIAccess)
        return this.message(
          "MIDI is unavailable here. Use a browser with Web MIDI on your trusted HTTPS Fabric page or localhost.",
        );
      const epoch = ++this.epoch;
      try {
        await this.api.ensure();
        const access = await navigator.requestMIDIAccess({ sysex: false });
        if (epoch !== this.epoch) return;
        this.access = access;
        access.onstatechange = () => this.inputs();
        this.inputs();
        this.message("MIDI enabled. Choose an input, then Learn a control.");
      } catch (error) {
        this.message("Could not enable MIDI: " + error.message);
      }
      this.render();
    }
    inputs() {
      const selected = this.port?.id,
        select = this.$("midi-input");
      select.replaceChildren();
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "Choose MIDI input";
      select.append(empty);
      const ports = [...(this.access?.inputs.values() || [])].filter(
        (port) => port.state !== "disconnected",
      );
      for (const port of ports) {
        const option = document.createElement("option");
        option.value = port.id;
        option.textContent =
          [port.manufacturer, port.name].filter(Boolean).join(" · ") ||
          "MIDI input";
        select.append(option);
      }
      if (selected && !ports.some((port) => port.id === selected)) {
        this.select("");
        this.message(
          "MIDI input disconnected. Held scratches stopped; main playback continues.",
        );
      } else select.value = selected || "";
      this.render();
    }
    select(id) {
      this.panic();
      this.learning = null;
      if (this.port) this.port.onmidimessage = null;
      this.port = null;
      const port = this.access?.inputs.get(id);
      if (port && port.state !== "disconnected") {
        this.port = port;
        this.profile = JSON.stringify([
          String(port.manufacturer || "").slice(0, 80),
          String(port.name || "MIDI input").slice(0, 80),
        ]);
        this.bindings = (this.profiles[this.profile] || []).filter((row) =>
          validBinding(row, this.actions),
        );
        port.onmidimessage = (event) => this.receive(event.data);
        this.message(
          "Ready: " +
            (port.name || "MIDI input") +
            ". Pick an action and press Learn.",
        );
      } else {
        this.bindings = [];
        this.profile = null;
      }
      this.$("midi-input").value = id;
      this.render();
    }
    persist() {
      if (!this.profile) return;
      this.profiles[this.profile] = this.bindings;
      const keys = Object.keys(this.profiles);
      while (keys.length > MAX_PROFILES) delete this.profiles[keys.shift()];
      try {
        localStorage.setItem(STORAGE, JSON.stringify(this.profiles));
      } catch {
        this.message("Mapping works for this session; browser saving failed.");
      }
      this.persistBanks();
    }
    receive(data) {
      const message = decode(data);
      if (!message) return;
      if (message.type === "cc" && [120, 123].includes(message.number)) {
        this.panic();
        return;
      }
      if (message.type !== "off")
        this.$("midi-last-message").textContent =
          "Channel " +
          (message.channel + 1) +
          " · " +
          (message.type === "cc" ? "CC " : "note ") +
          message.number +
          " · value " +
          message.value;
      const key = message.channel + ":" + message.number;
      if (message.type === "off") {
        const held = this.held.get(key);
        if (held) {
          this.held.delete(key);
          this.api.release(held);
        }
        return;
      }
      if (this.learning) {
        const wanted = this.learning === "fader" ? "cc" : "note";
        if (message.type !== wanted) return;
        const row = {
          type: message.type,
          channel: message.channel,
          number: message.number,
          action: this.learning,
          label: this.$("midi-label").value.trim().slice(0, 40),
        };
        // A trigger has one action, but an action can have several triggers.
        const sameTrigger = (old) =>
          old.type === row.type &&
          old.channel === row.channel &&
          old.number === row.number;
        const replaced = this.bindings.some(sameTrigger);
        const remaining = this.bindings.filter((old) => !sameTrigger(old));
        if (remaining.length >= MAX_BINDINGS)
          return this.message(
            "Mapping bank is full. Remove a trigger before adding another.",
          );
        this.bindings = remaining;
        this.bindings.push(row);
        this.learning = null;
        this.$("midi-label").value = "";
        this.persist();
        this.render();
        this.message(
          "Learned channel " +
            (row.channel + 1) +
            " " +
            (row.type === "note" ? "note " : "CC ") +
            row.number +
            (replaced
              ? ". Updated this trigger. Other triggers kept."
              : ". Added trigger. Existing assignments kept."),
        );
        return;
      }
      const row = this.bindings.find(
        (row) =>
          row.type === message.type &&
          row.channel === message.channel &&
          row.number === message.number,
      );
      if (!row) return;
      if (row.action === "fader") {
        this.api.fader(message.value / 127);
        return;
      }
      const heldMode =
        !!(this.$("midi-hold").checked || this.api.holdScratch?.()) &&
        row.action.startsWith("scratch:");
      if (heldMode && this.held.has(key)) return;
      const token = "midi:" + key;
      // Samples need note-off even in one-shot scratch mode: empty pads capture
      // while held, filled pads still retrigger on each note-on.
      if (heldMode || row.action.startsWith("sample:"))
        this.held.set(key, token);
      this.$("midi-last-hit").textContent =
        "Last hit: " + message.value + " / 127";
      Promise.resolve(
        this.api.trigger(
          row.action,
          token,
          heldMode,
          strength(message.value, this.sensitivity),
        ),
      ).catch((error) => this.message(error.message));
    }
    panic() {
      for (const token of this.held.values()) this.api.release(token, true);
      this.held.clear();
      this.api.panic();
    }
    disable() {
      ++this.epoch;
      this.panic();
      this.learning = null;
      if (this.port) this.port.onmidimessage = null;
      if (this.access) this.access.onstatechange = null;
      this.access = null;
      this.port = null;
      this.bindings = [];
      this.profile = null;
      this.$("midi-input").replaceChildren();
      this.render();
      this.message("MIDI disabled.");
    }
    snapshot() {
      return {
        format: "mercury-midi-setup",
        version: 1,
        profiles: JSON.parse(JSON.stringify(this.profiles)),
        sensitivity: this.sensitivity,
        hold: !!this.$("midi-hold").checked,
        ...(this.banks
          ? {
              banks: JSON.parse(JSON.stringify(this.banks)),
              activeBank: this.activeBank,
            }
          : {}),
      };
    }
    validateSetup(raw) {
      if (
        !raw ||
        raw.format !== "mercury-midi-setup" ||
        raw.version !== 1 ||
        !raw.profiles ||
        typeof raw.profiles !== "object" ||
        Array.isArray(raw.profiles) ||
        Object.keys(raw.profiles).length > MAX_PROFILES
      )
        throw Error("Invalid MIDI setup.");
      const profiles = Object.create(null);
      for (const [key, rows] of Object.entries(raw.profiles)) {
        if (
          key.length > 200 ||
          !Array.isArray(rows) ||
          rows.length > MAX_BINDINGS ||
          rows.some((row) => !validBinding(row, this.actions))
        )
          throw Error("Invalid MIDI mapping.");
        const addresses = new Set();
        for (const row of rows) {
          const a = [row.type, row.channel, row.number].join(":");
          if (addresses.has(a)) throw Error("Duplicate MIDI mapping.");
          addresses.add(a);
        }
        profiles[key] = rows.map((row) => ({
          type: row.type,
          channel: row.channel,
          number: row.number,
          action: row.action,
          label: String(row.label || "").slice(0, 40),
        }));
      }
      let banks;
      if (raw.banks !== undefined) {
        if (
          !Array.isArray(raw.banks) ||
          !raw.banks.length ||
          raw.banks.length > MAX_BANKS
        )
          throw Error("Invalid MIDI banks.");
        const ids = new Set();
        banks = raw.banks.map((bank) => {
          if (
            !bank ||
            typeof bank.id !== "string" ||
            !/^[a-z0-9_-]{1,80}$/i.test(bank.id) ||
            ids.has(bank.id) ||
            typeof bank.name !== "string" ||
            !bank.name.trim() ||
            bank.name.length > 40
          )
            throw Error("Invalid MIDI bank.");
          ids.add(bank.id);
          const validated = this.validateSetup({
            format: raw.format,
            version: 1,
            profiles: bank.profiles,
          });
          return { id: bank.id, name: bank.name, profiles: validated.profiles };
        });
        if (!ids.has(raw.activeBank)) throw Error("Choose a valid MIDI bank.");
      }
      return {
        format: "mercury-midi-setup",
        version: 1,
        profiles,
        ...(banks ? { banks, activeBank: raw.activeBank } : {}),
        sensitivity: Number.isFinite(raw.sensitivity)
          ? Math.max(0, Math.min(1, raw.sensitivity))
          : 0.75,
        hold: !!raw.hold,
      };
    }
    applySetup(raw) {
      const data = this.validateSetup(raw);
      this.panic();
      this.banks = data.banks || [
        { id: "default", name: "Default", profiles: data.profiles },
      ];
      this.activeBank = data.activeBank || "default";
      this.profiles = this.banks.find((b) => b.id === this.activeBank).profiles;
      this.sensitivity = data.sensitivity;
      this.$("midi-hold").checked = data.hold;
      this.bindings = (this.profiles[this.profile] || []).map((r) => ({
        ...r,
      }));
      this.$("midi-sensitivity").value = data.sensitivity * 100;
      this.$("midi-sensitivity-value").textContent = data.sensitivity
        ? Math.round(data.sensitivity * 100) + "%"
        : "Off · fixed strength";
      try {
        localStorage.setItem(STORAGE, JSON.stringify(this.profiles));
        localStorage.setItem(
          STORAGE + "-velocity",
          JSON.stringify(this.sensitivity),
        );
      } catch {
        this.message(
          "MIDI setup active for this session; browser saving failed.",
        );
      }
      this.persistBanks();
      this.render();
    }
    render() {
      if (this.banks) {
        const picker = this.$("midi-bank-main");
        picker.replaceChildren();
        for (const bank of this.banks) {
          const o = document.createElement("option");
          o.value = bank.id;
          o.textContent = bank.name;
          picker.append(o);
        }
        picker.value = this.activeBank;
        this.$("midi-bank-name").value =
          this.banks.find((b) => b.id === this.activeBank)?.name || "";
        this.$("midi-bank-delete").disabled = this.banks.length < 2;
      }
      const profilePicker = this.$("midi-profile"),
        previous = profilePicker.value;
      profilePicker.replaceChildren();
      for (const key of Object.keys(this.profiles)) {
        const o = document.createElement("option");
        o.value = key;
        try {
          o.textContent = JSON.parse(key).join(" · ");
        } catch {
          o.textContent = key;
        }
        profilePicker.append(o);
      }
      if (this.profiles[previous]) profilePicker.value = previous;
      this.$("midi-enable").disabled = !!this.access;
      this.$("midi-disable").disabled = !this.access;
      const list = this.$("midi-mappings");
      list.replaceChildren();
      for (const row of this.bindings) {
        const item = document.createElement("li");
        item.textContent =
          "Ch " +
          (row.channel + 1) +
          " · " +
          (row.type === "note" ? "note " : "CC ") +
          row.number +
          (row.label ? " · " + row.label : "") +
          " → " +
          this.api.actions.find((a) => a.id === row.action).name;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove";
        remove.ariaLabel = "Remove " + item.textContent;
        remove.onclick = () => {
          this.panic();
          this.learning = null;
          this.bindings = this.bindings.filter((binding) => binding !== row);
          this.persist();
          this.render();
          this.message("Removed this trigger. Other assignments kept.");
        };
        item.append(remove);
        list.append(item);
      }
      this.api.bindingsChanged?.(this.bindings);
    }
  }
  root.MercuryMidi = { strength, decode, validBinding, MercuryMidi };
})(globalThis);
