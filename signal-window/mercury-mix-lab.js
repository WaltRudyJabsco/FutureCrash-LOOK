/* Editable gesture scores; validated data is shared by import, storage and DSP. */
(function (root) {
  "use strict";
  const MAX_POINTS = 80,
    MAX_PRESETS = 32,
    STORAGE = "mercury-mix-custom-moves-v1";
  function validate(raw) {
    if (
      !raw ||
      typeof raw !== "object" ||
      !Array.isArray(raw.points) ||
      raw.points.length < 2 ||
      raw.points.length > MAX_POINTS
    )
      throw Error("A move needs 2–80 points.");
    const points = raw.points.map((p, i) => {
      if (
        !Array.isArray(p) ||
        p.length !== 3 ||
        p.some((x) => !Number.isFinite(x) || x < 0 || x > 1) ||
        (i && p[0] <= raw.points[i - 1][0])
      )
        throw Error("Points need increasing times and values between 0 and 1.");
      return [...p];
    });
    if (points[0][0] !== 0 || points.at(-1)[0] !== 1)
      throw Error("The first and last times must be 0 and 1.");
    const beats = raw.beats ?? 1,
      seconds = raw.seconds ?? null;
    if (
      !Number.isFinite(beats) ||
      beats < 0.25 ||
      beats > 8 ||
      (seconds !== null &&
        (!Number.isFinite(seconds) || seconds < 0.1 || seconds > 12))
    )
      throw Error("Use ¼–8 beats or 0.1–12 seconds.");
    const key = String(raw.key || "").toLowerCase();
    if (key && !root.MercuryMoves.moves.some((m) => m.key === key))
      throw Error("Choose one of the existing scratch keys.");
    return {
      id: String(raw.id || "").slice(0, 100),
      name:
        String(raw.name || "Custom move")
          .trim()
          .slice(0, 80) || "Custom move",
      hint: "Custom Scratch Lab score",
      key,
      beats,
      seconds,
      restore: raw.restore !== false,
      points,
    };
  }
  function collection(raw) {
    if (!Array.isArray(raw) || raw.length > MAX_PRESETS)
      throw Error("Keep up to 32 custom moves.");
    return raw.map(validate);
  }
  function captured(rows) {
    if (rows.length < 3)
      throw Error("Record a little longer, moving the platter.");
    const start = rows[0][0],
      duration = rows.at(-1)[0] - start;
    const lo = Math.min(...rows.map((r) => r[1])),
      hi = Math.max(...rows.map((r) => r[1]));
    if (hi - lo > 2)
      throw Error(
        "Keep the recorded platter movement inside a two-second sound window.",
      );
    if (duration < 0.1 || hi - lo < 0.005)
      throw Error(
        "No record movement captured. Drag the selected platter while recording.",
      );
    const unique = rows.filter((r, i) => !i || r[0] > rows[i - 1][0]);
    const points = unique.map((r) => [
      (r[0] - start) / duration,
      (r[1] - lo) / (hi - lo),
      Math.max(0, Math.min(1, r[2])),
    ]);
    points[0][0] = 0;
    points.at(-1)[0] = 1;
    return { points, cue: lo, span: hi - lo, seconds: Math.min(12, duration) };
  }
  class ScratchLab {
    constructor(api) {
      this.api = api;
      this.$ = (id) => document.getElementById(id);
      this.saved = [];
      this.rows = [];
      try {
        this.saved = collection(
          JSON.parse(localStorage.getItem(STORAGE) || "[]"),
        );
      } catch {
        this.message(
          "Saved moves could not be read; built-ins are still available.",
        );
      }
      this.publish();
      this.bind();
      this.pick("baby");
    }
    message(text) {
      this.$("lab-status").textContent = text;
    }
    publish() {
      root.MercuryMoves.custom = this.saved;
      this.api.changed();
    }
    persist() {
      this.publish();
      try {
        localStorage.setItem(STORAGE, JSON.stringify(this.saved));
        return true;
      } catch {
        this.message(
          "Move is ready for this session; browser saving failed. Export a copy.",
        );
        return false;
      }
    }
    options() {
      const select = this.$("lab-preset"),
        value = select.value;
      select.replaceChildren();
      for (const m of [...root.MercuryMoves.moves, ...this.saved]) {
        const o = document.createElement("option");
        o.value = m.id;
        o.textContent =
          m.name + (m.id.startsWith("custom-") ? " · custom" : "");
        select.append(o);
      }
      select.value = value;
    }
    pick(id) {
      const m = root.MercuryMoves.byId(id) || root.MercuryMoves.moves[0];
      this.draft = validate(m);
      this.source = id;
      this.options();
      this.$("lab-preset").value = m.id;
      this.$("lab-name").value = m.name;
      this.$("lab-key").value = m.id.startsWith("custom-") ? m.key : "";
      this.$("lab-beats").value = m.beats || 1;
      this.$("lab-seconds").value = m.seconds || 1;
      this.$("lab-timing").value = m.seconds ? "free" : "beats";
      this.$("lab-restore").checked = m.restore !== false;
      this.render();
    }
    read() {
      const inputs = [...this.$("lab-points").querySelectorAll("tr")];
      const points = inputs.map((row) =>
        [...row.querySelectorAll("input")].map((input) =>
          input.value === "" ? NaN : Number(input.value),
        ),
      );
      return validate({
        ...this.draft,
        points: points.length ? points : this.draft.points,
        name: this.$("lab-name").value,
        key: this.$("lab-key").value,
        beats: Number(this.$("lab-beats").value),
        seconds:
          this.$("lab-timing").value === "free"
            ? Number(this.$("lab-seconds").value)
            : null,
        restore: this.$("lab-restore").checked,
      });
    }
    graphs() {
      for (const [id, column] of [
        ["lab-motion", 1],
        ["lab-gate", 2],
      ]) {
        const svg = this.$(id);
        svg.replaceChildren();
        const make = (tag, attrs) => {
          const el = document.createElementNS(
            "http://www.w3.org/2000/svg",
            tag,
          );
          for (const [k, v] of Object.entries(attrs))
            el.setAttribute(k, String(v));
          svg.append(el);
          return el;
        };
        for (let i = 0; i <= 4; i++) {
          make("line", {
            x1: 20 + i * 140,
            y1: 15,
            x2: 20 + i * 140,
            y2: 145,
            class: "lab-grid",
          });
          make("line", {
            x1: 20,
            y1: 15 + i * 32.5,
            x2: 580,
            y2: 15 + i * 32.5,
            class: "lab-grid",
          });
        }
        const ps = this.draft.points;
        let d = "";
        ps.forEach((p, i) => {
          const x = 20 + p[0] * 560,
            y = 145 - p[column] * 130;
          if (!i) d = `M ${x} ${y}`;
          else if (column === 2) d += ` H ${x} V ${y}`;
          else d += ` L ${x} ${y}`;
        });
        make("path", { d, class: "lab-curve", fill: "none" });
        ps.forEach((p, i) =>
          make("circle", {
            cx: 20 + p[0] * 560,
            cy: 145 - p[column] * 130,
            r: 5,
            "data-point": i,
            class: "lab-point",
          }),
        );
      }
    }
    render() {
      this.$("lab-delete").disabled = !this.source?.startsWith("custom-");
      this.graphs();
      const tbody = this.$("lab-points");
      tbody.replaceChildren();
      this.draft.points.forEach((p, i) => {
        const row = document.createElement("tr");
        p.forEach((v, j) => {
          const td = document.createElement("td"),
            input = document.createElement("input");
          input.type = "number";
          input.min = "0";
          input.max = "1";
          input.step = ".001";
          input.value = Number(v.toFixed(3));
          input.setAttribute(
            "aria-label",
            `Point ${i + 1} ${["time", "position", "fader"][j]}`,
          );
          input.disabled =
            j === 0 && (i === 0 || i === this.draft.points.length - 1);
          input.oninput = () => {
            const previous = this.draft.points[i][j];
            this.draft.points[i][j] =
              input.value === "" ? NaN : Number(input.value);
            try {
              validate(this.draft);
              input.setCustomValidity("");
              this.graphs();
              if (this.$("lab-live").checked) {
                clearTimeout(this.liveTimer);
                this.liveTimer = setTimeout(() => this.audition(), 150);
              }
            } catch (error) {
              this.draft.points[i][j] = previous;
              input.setCustomValidity(error.message);
            }
          };
          td.append(input);
          row.append(td);
        });
        const td = document.createElement("td"),
          del = document.createElement("button");
        del.textContent = "Remove";
        del.disabled = i === 0 || i === this.draft.points.length - 1;
        del.onclick = () => {
          this.draft.points.splice(i, 1);
          this.edited();
        };
        td.append(del);
        row.append(td);
        tbody.append(row);
      });
    }
    edited() {
      this.render();
      if (this.$("lab-live").checked) {
        clearTimeout(this.liveTimer);
        this.liveTimer = setTimeout(() => this.audition(), 150);
      }
    }
    async audition() {
      try {
        await this.api.play(this.read(), this.$("lab-loop").checked);
        this.message(
          "Auditioning on the selected deck. Stop or close to finish.",
        );
      } catch (e) {
        this.message(e.message);
      }
    }
    save(copy = false) {
      try {
        const m = this.read();
        const existing =
          !copy && this.source?.startsWith("custom-")
            ? this.saved.findIndex((x) => x.id === this.source)
            : -1;
        if (existing < 0 && this.saved.length >= MAX_PRESETS)
          throw Error(
            "The custom bank is full; remove a move or export it first.",
          );
        m.id =
          existing >= 0
            ? this.saved[existing].id
            : "custom-" + crypto.randomUUID();
        if (m.key)
          this.saved.forEach((x) => {
            if (x.key === m.key) x.key = "";
          });
        if (existing >= 0) this.saved[existing] = m;
        else this.saved.push(m);
        const stored = this.persist();
        this.pick(m.id);
        this.message(
          (stored
            ? "Saved in this browser"
            : "Session only; browser saving failed. Export a copy") +
            (m.key
              ? " · " + m.key.toUpperCase() + " now plays this move."
              : "."),
        );
      } catch (e) {
        this.message(e.message);
      }
    }
    startCapture() {
      if (this.captureTimer)
        return this.message("Finish the active gesture capture first.");
      try {
        this.api.stop();
        const sample = this.api.sample();
        if (!sample) throw Error("Load a track on the selected deck first.");
        this.captureDeck = sample.deck;
        this.rows = [];
        this.captureStart = performance.now();
        this.$("lab-dialog").close();
        this.$("lab-capture-bar").hidden = false;
        const tick = () => {
          const r = this.api.sample(this.captureDeck);
          if (!r) {
            this.finishCapture();
            return;
          }
          this.rows.push([
            (performance.now() - this.captureStart) / 1000,
            r.position,
            r.gate,
          ]);
          if (
            this.rows.length >= 74 ||
            performance.now() - this.captureStart >= 6000
          )
            this.finishCapture();
        };
        tick();
        this.captureTimer = setInterval(tick, 80);
      } catch (e) {
        this.message(e.message);
      }
    }
    finishCapture() {
      clearInterval(this.captureTimer);
      this.captureTimer = null;
      this.$("lab-capture-bar").hidden = true;
      if (!this.rows.length) return;
      try {
        const score = captured(this.rows);
        this.draft = validate({
          name: "Recorded gesture",
          points: score.points,
          seconds: score.seconds,
        });
        this.source = null;
        this.$("lab-name").value = "Recorded gesture";
        this.$("lab-key").value = "";
        this.$("lab-timing").value = "free";
        this.$("lab-seconds").value = score.seconds.toFixed(2);
        this.api.mark(this.captureDeck, score.cue, score.span);
        this.render();
        this.message(
          "Gesture sketch captured. Refine the points and save a preset.",
        );
      } catch (e) {
        this.message(e.message);
      }
      this.rows = [];
      this.$("lab-dialog").showModal();
    }
    bind() {
      this.options();
      for (const move of root.MercuryMoves.moves) {
        const o = document.createElement("option");
        o.value = move.key;
        o.textContent = move.key.toUpperCase();
        this.$("lab-key").append(o);
      }
      this.$("lab-open").onclick = () => {
        if (this.captureTimer) return this.finishCapture();
        this.api.prepare?.();
        this.$("lab-dialog").showModal();
      };
      this.$("lab-preset").onchange = (e) => this.pick(e.target.value);
      this.$("lab-save").onclick = () => this.save();
      this.$("lab-duplicate").onclick = () => this.save(true);
      this.$("lab-delete").onclick = () => {
        this.saved = this.saved.filter((m) => m.id !== this.source);
        this.persist();
        this.pick("baby");
        this.message(
          "Custom move removed; its original scratch key is restored.",
        );
      };
      this.$("lab-new").onclick = () => {
        this.pick("baby");
        this.source = null;
        this.$("lab-name").value = "New move";
        this.$("lab-key").value = "";
      };
      this.$("lab-play").onclick = () => this.audition();
      this.$("lab-stop").onclick = () => this.api.stop();
      this.$("lab-dialog").addEventListener("close", () => {
        clearTimeout(this.liveTimer);
        this.api.stop();
      });
      this.$("lab-record").onclick = () => this.startCapture();
      this.$("lab-capture-stop").onclick = () => this.finishCapture();
      this.$("lab-add").onclick = () => {
        if (this.draft.points.length >= MAX_POINTS)
          return this.message("80-point limit reached.");
        let i = 0;
        this.draft.points.slice(0, -1).forEach((p, j) => {
          if (
            this.draft.points[j + 1][0] - p[0] >
            this.draft.points[i + 1][0] - this.draft.points[i][0]
          )
            i = j;
        });
        const a = this.draft.points[i],
          b = this.draft.points[i + 1];
        this.draft.points.splice(i + 1, 0, [
          (a[0] + b[0]) / 2,
          (a[1] + b[1]) / 2,
          a[2],
        ]);
        this.edited();
      };
      for (const [id, col] of [
        ["lab-motion", 1],
        ["lab-gate", 2],
      ]) {
        const svg = this.$(id);
        let selected = null;
        const point = (e) => {
          const r = svg.getBoundingClientRect();
          return [
            Math.max(
              0,
              Math.min(1, (((e.clientX - r.left) / r.width) * 600 - 20) / 560),
            ),
            Math.max(
              0,
              Math.min(1, (145 - ((e.clientY - r.top) / r.height) * 160) / 130),
            ),
          ];
        };
        svg.onpointerdown = (e) => {
          e.preventDefault();
          const [t, v] = point(e);
          let nearest = 0;
          this.draft.points.forEach((p, i) => {
            if (
              Math.abs(p[0] - t) < Math.abs(this.draft.points[nearest][0] - t)
            )
              nearest = i;
          });
          if (
            Math.abs(this.draft.points[nearest][0] - t) > 0.025 &&
            this.draft.points.length < MAX_POINTS
          ) {
            const before = this.draft.points.findLastIndex((p) => p[0] < t);
            const p = [
              t,
              this.draft.points[Math.max(0, before)][1],
              this.draft.points[Math.max(0, before)][2],
            ];
            p[col] = v;
            this.draft.points.splice(before + 1, 0, p);
            nearest = before + 1;
          }
          selected = nearest;
          svg.setPointerCapture(e.pointerId);
          this.render();
        };
        svg.onpointermove = (e) => {
          if (selected === null) return;
          const [t, v] = point(e),
            ps = this.draft.points,
            p = ps[selected];
          if (selected > 0 && selected < ps.length - 1) {
            const gap = Math.min(
              0.001,
              (ps[selected + 1][0] - ps[selected - 1][0]) / 4,
            );
            p[0] = Math.max(
              ps[selected - 1][0] + gap,
              Math.min(ps[selected + 1][0] - gap, t),
            );
          }
          p[col] = v;
          this.render();
        };
        svg.onpointerup = svg.onpointercancel = () => {
          selected = null;
          this.edited();
        };
      }
      this.$("lab-export").onclick = () => {
        try {
          const data = JSON.stringify(
            {
              schema: "mercury-scratch-v1",
              moves: this.saved.length ? this.saved : [this.read()],
            },
            null,
            2,
          );
          const a = document.createElement("a");
          a.href = URL.createObjectURL(
            new Blob([data], { type: "application/json" }),
          );
          a.download = "Mercury Scratch Lab.json";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        } catch (e) {
          this.message(e.message);
        }
      };
      this.$("lab-import").onchange = async (e) => {
        try {
          const file = e.target.files[0];
          if (!file) return;
          if (file.size > 256 * 1024) throw Error("Preset file is too large.");
          const data = JSON.parse(await file.text());
          if (data.schema !== "mercury-scratch-v1")
            throw Error("Not a Mercury Scratch Lab file.");
          const bank = collection(data.moves);
          if (this.saved.length + bank.length > MAX_PRESETS)
            throw Error("Import would exceed 32 custom moves.");
          for (const m of bank) {
            m.id = "custom-" + crypto.randomUUID();
            m.key = "";
            this.saved.push(m);
          }
          this.persist();
          this.pick(bank[0]?.id || "baby");
          this.message("Imported as unassigned custom moves.");
        } catch (e) {
          this.message(e.message);
        }
        e.target.value = "";
      };
      window.addEventListener("pagehide", () => {
        clearInterval(this.captureTimer);
        clearTimeout(this.liveTimer);
      });
    }
  }
  root.MercuryLab = { validate, collection, captured, ScratchLab };
})(globalThis);
