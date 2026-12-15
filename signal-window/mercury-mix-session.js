/* Portable project container and record memory. No UI or audio processing here. */
(function (root) {
  "use strict";
  const MAX_BYTES = 512 * 1024 * 1024,
    MAX_FILE = 48 * 1024 * 1024,
    MAX_RECORDS = 64,
    MAX_HEADER = 2 * 1024 * 1024;
  const MAGIC = "MIXPROJ2";
  const clamp = (v, a, b) =>
    Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
  function scratchSettings(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    return {
      release: raw.release === "play" ? "play" : "finish",
      pace: clamp(raw.pace ?? 1, 0.5, 1.5),
      feel: clamp(raw.feel ?? 0, 0, 0.05),
    };
  }
  function marks(raw = {}, duration = 480) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw Error("Invalid record markings.");
    const cues = Array.from({ length: 4 }, (_, i) =>
      Number.isFinite(raw.cues?.[i])
        ? clamp(raw.cues[i], 0, Math.max(0, duration - 0.01))
        : null,
    );
    const scratchSpans = Array.from({ length: 4 }, (_, i) =>
      Number.isFinite(raw.scratchSpans?.[i])
        ? clamp(raw.scratchSpans[i], 0.001, 2)
        : null,
    );
    return {
      cues,
      scratchSpans,
      scratchSettings: Array.from({ length: 4 }, (_, i) =>
        scratchSettings(raw.scratchSettings?.[i]),
      ),
      scratchSlot: Math.round(clamp(raw.scratchSlot ?? 0, 0, 3)),
      note: String(raw.note || "").slice(0, 500),
    };
  }
  function recordKey(track) {
    if (
      typeof track?.annotationKey === "string" &&
      track.annotationKey.length < 700 &&
      /^(fabric:|local:[a-f0-9]{64}$|demo:[01]$|starter:[01]$)/.test(
        track.annotationKey,
      )
    )
      return track.annotationKey;
    if (track?.kind === "local" && /^local:[a-f0-9]{64}$/.test(track.localKey))
      return track.localKey;
    if (track?.kind === "fabric")
      return (
        "fabric:" +
        JSON.stringify([
          String(track.node || "").slice(0, 200),
          String(track.id || "").slice(0, 300),
        ])
      );
    if (track?.kind === "starter" && [0, 1].includes(track.starter))
      return "starter:" + track.starter;
    if (track?.kind === "demo" && [0, 1].includes(track.demo))
      return "demo:" + track.demo;
    return null;
  }
  async function hash(blob) {
    return Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
  }
  async function pack(meta, parts) {
    const names = new Set();
    let bytes = 0;
    const entries = [];
    if (parts.length > 160) throw Error("Too many project attachments.");
    for (const part of parts) {
      if (
        !/^[a-z0-9_-]{1,100}$/i.test(part.name) ||
        names.has(part.name) ||
        !(part.blob instanceof Blob)
      )
        throw Error("Invalid project attachment.");
      if (part.blob.size > 256 * 1024 * 1024)
        throw Error("A project attachment is too large.");
      names.add(part.name);
      bytes += part.blob.size;
      if (bytes > MAX_BYTES)
        throw Error(
          "Project exceeds 512 MB. Save without source music or remove unused records.",
        );
      entries.push({
        name: part.name,
        size: part.blob.size,
        type: String(part.blob.type || "application/octet-stream").slice(
          0,
          100,
        ),
        sha256: await hash(part.blob),
      });
    }
    const header = new TextEncoder().encode(
      JSON.stringify({
        format: "mercury-mix-project",
        version: 2,
        meta,
        entries,
      }),
    );
    if (header.length > MAX_HEADER || header.length + 12 + bytes > MAX_BYTES)
      throw Error("Project exceeds the portable size limit.");
    const prefix = new Uint8Array(12);
    prefix.set(new TextEncoder().encode(MAGIC));
    new DataView(prefix.buffer).setUint32(8, header.length, true);
    return new Blob([prefix, header, ...parts.map((p) => p.blob)], {
      type: "application/octet-stream",
    });
  }
  async function unpack(file) {
    if (!(file instanceof Blob) || file.size < 12 || file.size > MAX_BYTES)
      throw Error("Choose a Mercury Mix project under 512 MB.");
    const prefix = await file.slice(0, 12).arrayBuffer();
    if (new TextDecoder().decode(new Uint8Array(prefix, 0, 8)) !== MAGIC)
      throw Error("Not a Mercury Mix project.");
    const length = new DataView(prefix).getUint32(8, true);
    if (length < 2 || length > MAX_HEADER || length + 12 > file.size)
      throw Error("Invalid project header.");
    const header = JSON.parse(await file.slice(12, 12 + length).text());
    if (
      header.format !== "mercury-mix-project" ||
      header.version !== 2 ||
      !Array.isArray(header.entries) ||
      header.entries.length > 160 ||
      !header.meta ||
      typeof header.meta !== "object"
    )
      throw Error("Unsupported project format.");
    let offset = 12 + length;
    const parts = new Map();
    for (const e of header.entries) {
      if (
        !e ||
        !/^[-a-z0-9_]{1,100}$/i.test(e.name) ||
        parts.has(e.name) ||
        !Number.isSafeInteger(e.size) ||
        e.size < 0 ||
        e.size > 256 * 1024 * 1024 ||
        !/^([a-f0-9]{64})$/.test(e.sha256) ||
        offset + e.size > file.size
      )
        throw Error("Invalid or truncated project attachment.");
      const blob = file.slice(
        offset,
        offset + e.size,
        String(e.type || "application/octet-stream").slice(0, 100),
      );
      if ((await hash(blob)) !== e.sha256)
        throw Error(
          "Project checksum failed: " + e.name + ". Nothing was opened.",
        );
      parts.set(e.name, blob);
      offset += e.size;
    }
    if (offset !== file.size)
      throw Error("Unexpected data at the end of the project.");
    return { meta: header.meta, parts };
  }
  class RecordStore {
    constructor() {
      this.files = new Map();
      this.defaults = new Map();
      this.active = [];
      this.metadata = new Map();
      this.ready = this.restore();
    }
    database() {
      if (!this.dbPromise)
        this.dbPromise = new Promise((resolve, reject) => {
          if (!root.indexedDB)
            return reject(Error("Browser record storage unavailable."));
          const request = indexedDB.open("mercury-mix-records", 2);
          request.onupgradeneeded = () => {
            for (const [name, keyPath] of [
              ["files", "localKey"],
              ["marks", "key"],
              ["recovery", "key"],
            ])
              if (!request.result.objectStoreNames.contains(name))
                request.result.createObjectStore(name, { keyPath });
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      return this.dbPromise;
    }
    async all(store) {
      const db = await this.database();
      return new Promise((resolve, reject) => {
        const r = db.transaction(store).objectStore(store).getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    async write(store, row) {
      const db = await this.database();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put(row);
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () =>
          reject(tx.error || Error("Browser storage failed."));
      });
    }
    async get(store, key) {
      const db = await this.database();
      return new Promise((resolve, reject) => {
        const r = db.transaction(store).objectStore(store).get(key);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    async persistActive() {
      const rows = this.active
        .map((key) => this.files.get(key) || this.metadata.get(key))
        .filter(Boolean)
        .map((row) => ({
          localKey: row.localKey,
          localName: row.localName,
          title: row.title,
          annotationKey: row.annotationKey,
        }));
      await this.write("recovery", { key: "active-crate", rows });
    }
    async cached(key) {
      if (this.files.has(key)) return this.files.get(key);
      try {
        const row = await this.get("files", key);
        if (
          row?.file instanceof Blob &&
          row.file.size <= MAX_FILE &&
          row.localKey === key
        ) {
          this.files.set(key, row);
          return row;
        }
      } catch {}
      return null;
    }
    async restore() {
      try {
        const [files, defaults, saved] = await Promise.all([
          this.all("files"),
          this.all("marks"),
          this.get("recovery", "active-crate"),
        ]);
        let bytes = 0;
        const all = new Map(files.map((row) => [row.localKey, row]));
        const rows = Array.isArray(saved?.rows) ? saved.rows : files;
        for (const row of rows.slice(0, MAX_RECORDS))
          if (/^local:[a-f0-9]{64}$/.test(row.localKey)) {
            this.metadata.set(row.localKey, {
              localKey: row.localKey,
              localName: String(row.localName || "Local audio").slice(0, 200),
              title: String(row.title || row.localName || "Local audio").slice(
                0,
                200,
              ),
              annotationKey: row.annotationKey,
            });
            this.active.push(row.localKey);
          }
        for (const entry of this.active) {
          const row = all.get(entry);
          if (!row) continue;
          if (
            recordKey({ ...row, kind: "local" }) &&
            row.file instanceof Blob &&
            row.file.size <= MAX_FILE
          ) {
            bytes += row.file.size;
            if (bytes <= MAX_BYTES) this.files.set(row.localKey, row);
          }
        }
        for (const row of defaults.slice(0, 4096))
          if (typeof row.key === "string" && row.key.length < 700)
            this.defaults.set(row.key, marks(row.marks));
      } catch {
        this.storageUnavailable = true;
      }
    }
    async add(file) {
      await this.ready;
      if (!(file instanceof Blob) || !file.size || file.size > MAX_FILE)
        throw Error("Choose an audio file smaller than 48 MB.");
      const localKey = "local:" + (await hash(file));
      if (!this.active.includes(localKey) && this.active.length >= MAX_RECORDS)
        throw Error(
          "The local crate holds up to 64 records. Remove an unused record first.",
        );
      if (
        !this.active.includes(localKey) &&
        this.active.reduce(
          (n, key) => n + (this.files.get(key)?.file.size || 0),
          0,
        ) +
          file.size >
          MAX_BYTES
      )
        throw Error("The local crate is at its 512 MB limit.");
      const localName = String(file.name || "Local audio").slice(0, 200),
        row = this.files.get(localKey) || {
          localKey,
          localName,
          title: localName.replace(/\.[^.]+$/, ""),
          file,
        };
      this.files.set(localKey, row);
      if (!this.active.includes(localKey)) this.active.push(localKey);
      try {
        await this.write("files", row);
        await this.persistActive();
        this.storageUnavailable = false;
      } catch {
        this.storageUnavailable = true;
      }
      return row;
    }
    async previous() {
      const db = await this.database();
      return new Promise((resolve, reject) => {
        const r = db
          .transaction("recovery")
          .objectStore("recovery")
          .get("previous");
        r.onsuccess = () => resolve(r.result?.file);
        r.onerror = () => reject(r.error);
      });
    }
    async remember(key, value) {
      if (!key) throw Error("Load a record before saving its marks.");
      const clean = marks(value);
      await this.write("marks", { key, marks: clean });
      this.defaults.set(key, clean);
      return clean;
    }
    async forget(key) {
      const db = await this.database();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").delete(key);
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      this.files.delete(key);
      this.active = this.active.filter((k) => k !== key);
      this.metadata.delete(key);
      await this.persistActive();
      // Keep tiny annotations so re-importing the record can recover its markings.
    }
  }
  root.MercurySession = {
    MAX_BYTES,
    MAX_FILE,
    MAX_RECORDS,
    marks,
    scratchSettings,
    recordKey,
    hash,
    pack,
    unpack,
    RecordStore,
  };
})(globalThis);
