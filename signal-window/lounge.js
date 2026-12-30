/* The Lounge composes existing Fabric services; it does not own a second catalog or brain. */
export class ShuffleQueue {
  constructor(random = Math.random) {
    this.random = random;
    this.rows = [];
    this.index = -1;
  }
  replace(rows) {
    const id = this.current()?.id;
    this.rows = [...rows];
    for (let i = this.rows.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [this.rows[i], this.rows[j]] = [this.rows[j], this.rows[i]];
    }
    this.index = this.rows.findIndex((r) => r.id === id);
  }
  current() {
    return this.rows[this.index] || null;
  }
  step(direction = 1) {
    if (!this.rows.length) return null;
    this.index =
      this.index < 0
        ? direction < 0
          ? this.rows.length - 1
          : 0
        : (this.index + direction + this.rows.length) % this.rows.length;
    return this.current();
  }
}
export function safeMediaURL(value, origin) {
  try {
    const url = new URL(value, origin);
    return url.origin === new URL(origin).origin &&
      /^\/api\/(museum\/image|gypsy\/image|media\/browser)$/.test(url.pathname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function contextSummary(art, film) {
  return [
    art
      ? "Museum artwork: " +
        [art.title, art.artist, art.date, art.id].filter(Boolean).join(" · ")
      : "",
    film ? "Selected movie: " + film.title : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1200);
}
export function boundedRows(value) {
  return Array.isArray(value)
    ? value.filter(
        (r) => r && typeof r.id === "string" && typeof r.title === "string",
      )
    : [];
}
async function start() {
  const $ = (id) => document.getElementById(id),
    museum = new ShuffleQueue(),
    gypsy = new ShuffleQueue();
  let room = null,
    authorized = false,
    stopped = false,
    authTimer = null,
    museumTimer = null,
    gypsyTimer = null,
    museumHold = true,
    gypsyHold = false;
  let museumEpoch = 0,
    gypsyEpoch = 0,
    art = null,
    animation = null,
    films = [],
    filmIndex = -1,
    film = null,
    busy = false,
    recorder = null,
    micStream = null,
    voiceTimer = null,
    voiceEpoch = 0,
    voicePending = false,
    cancelVoice = false,
    history = [];
  let session;
  try {
    session = localStorage.getItem("fabric-lounge-session");
  } catch {}
  if (!/^lounge-[a-zA-Z0-9-]{8,80}$/.test(session || ""))
    session = "lounge-" + crypto.randomUUID();
  function saveSession() {
    try {
      localStorage.setItem("fabric-lounge-session", session);
    } catch {}
  }
  saveSession();
  const bookmark = new URL("/lounge", location.origin).href;
  $("bookmark-url").textContent = bookmark;
  const message = (id, text, error = false) => {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle("error", error);
  };
  async function request(path, { value, body, type, timeout = 60000 } = {}) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(path, {
        method: value || body ? "POST" : "GET",
        headers: value
          ? { "Content-Type": "application/json" }
          : type
            ? { "Content-Type": type }
            : {},
        body: value ? JSON.stringify(value) : body,
        cache: "no-store",
        signal: controller.signal,
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw Error("Fabric returned an unreadable response");
      }
      if (response.status === 401) {
        authorized = false;
        checkAuth();
      }
      if (!response.ok || result.error)
        throw Error(result.error || "Fabric returned HTTP " + response.status);
      return result;
    } catch (error) {
      if (error.name === "AbortError")
        throw Error("This request timed out. No automatic retry was sent.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  function syncSignal(text) {
    room?.signal(text, !!recorder && recorder.state === "recording");
  }
  function renderHistory() {
    $("conversation").replaceChildren();
    for (const row of history.slice(-30)) {
      const p = document.createElement("p"),
        label = document.createElement("strong");
      label.textContent = row.role === "user" ? "YOU" : "SIGNAL";
      p.append(label, document.createTextNode(row.text));
      $("conversation").append(p);
    }
    $("conversation").scrollTop = $("conversation").scrollHeight;
  }
  function append(role, text) {
    history.push({ role, text });
    renderHistory();
  }
  function say(text) {
    if (!$("speak-replies").checked || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 3500));
    utterance.rate = 1;
    utterance.onerror = () =>
      message(
        "signal-status",
        "Reply is shown above; browser speech could not play.",
        true,
      );
    speechSynthesis.speak(utterance);
  }
  async function ask(text) {
    if (!authorized)
      return message(
        "signal-status",
        "Approve this browser before asking Signal.",
        true,
      );
    if (busy) return;
    text = text.trim();
    if (!text) return;
    busy = true;
    $("send-question").disabled = true;
    $("talk").disabled = true;
    append("user", text);
    $("question").value = "";
    message("signal-status", "Signal is thinking…");
    syncSignal("Thinking about: " + text);
    const statusTimer = setTimeout(
      () =>
        message(
          "signal-status",
          "Still working through the Fabric. Your question is in progress…",
        ),
      15000,
    );
    try {
      const result = await request("/api/lounge/chat", {
        value: { text, session, context: contextSummary(art, film) },
        timeout: 215000,
      });
      if (!result.text)
        throw Error(
          "Signal returned no answer. The request was not reported complete.",
        );
      append("assistant", result.text);
      syncSignal(result.text);
      message("signal-status", "Reply ready · microphone off.");
      say(result.text);
      // Signal can prepare browser media; the user starts it on this headset.
      const row = result.media?.queue?.[0];
      if (row && typeof row.id === "string" && typeof row.node === "string") {
        const prepared = {
          id: row.id,
          title: String(row.title || "Signal selection"),
          stream:
            "/api/media/browser?" +
            new URLSearchParams({ node: row.node, id: row.id }),
        };
        films.unshift(prepared);
        renderFilms();
        selectFilm(0);
        message(
          "theater-status",
          "Signal prepared " + prepared.title + ". Press Play here to watch.",
        );
      }
    } catch (error) {
      message("signal-status", error.message, true);
      syncSignal(error.message);
    } finally {
      clearTimeout(statusTimer);
      busy = false;
      $("send-question").disabled = false;
      $("talk").disabled = false;
    }
  }
  function releaseMic() {
    micStream?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    micStream = null;
    clearTimeout(voiceTimer);
  }
  function cancelRecording() {
    voiceEpoch++;
    cancelVoice = true;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    releaseMic();
    $("talk").textContent = "Talk to Signal";
    $("talk").classList.remove("recording");
    $("cancel-voice").hidden = true;
    syncSignal("Microphone off. Recording cancelled.");
  }
  async function talk() {
    if (busy || voicePending) return;
    if (!authorized)
      return message("signal-status", "Approve this browser first.", true);
    if (recorder?.state === "recording") {
      recorder.stop();
      return;
    }
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder
    )
      return message(
        "signal-status",
        "Voice needs HTTPS and microphone recording support. You can type your question below.",
        true,
      );
    window.speechSynthesis?.cancel();
    const epoch = ++voiceEpoch;
    voicePending = true;
    cancelVoice = false;
    let chunks = [],
      bytes = 0;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (epoch !== voiceEpoch || stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStream = stream;
      const mime = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
      const current = recorder;
      current.ondataavailable = (event) => {
        bytes += event.data.size;
        if (bytes <= 4 * 1024 * 1024) chunks.push(event.data);
        else {
          cancelVoice = true;
          if (current.state !== "inactive") current.stop();
          message(
            "signal-status",
            "Recording was too large; nothing sent.",
            true,
          );
        }
      };
      current.onerror = () => {
        cancelVoice = true;
        releaseMic();
        message(
          "signal-status",
          "Microphone recording failed; nothing sent.",
          true,
        );
      };
      current.onstop = async () => {
        releaseMic();
        recorder = null;
        $("talk").textContent = "Talk to Signal";
        $("talk").classList.remove("recording");
        $("cancel-voice").hidden = true;
        if (cancelVoice || epoch !== voiceEpoch || stopped) return;
        try {
          const clip = new Blob(chunks, {
            type: current.mimeType || mime || "audio/webm",
          });
          chunks = [];
          if (!clip.size) throw Error("No microphone audio was captured");
          voicePending = true;
          $("talk").disabled = true;
          message("signal-status", "Transcribing locally…");
          syncSignal("Transcribing your voice locally…");
          const result = await request("/api/lounge/transcribe", {
            body: clip,
            type: clip.type,
            timeout: 185000,
          });
          if (epoch !== voiceEpoch || stopped) return;
          $("question").value = result.text;
          voicePending = false;
          await ask(result.text);
        } catch (error) {
          message("signal-status", error.message, true);
          syncSignal(error.message);
        } finally {
          voicePending = false;
          $("talk").disabled = false;
        }
      };
      stream.getAudioTracks().forEach(
        (track) =>
          (track.onended = () => {
            cancelRecording();
            message(
              "signal-status",
              "Microphone disconnected; nothing sent.",
              true,
            );
          }),
      );
      current.start(250);
      $("talk").textContent = "Finish & send";
      $("talk").classList.add("recording");
      $("cancel-voice").hidden = false;
      message(
        "signal-status",
        "Recording · press Finish & send · up to 45 seconds.",
      );
      syncSignal("Listening. Press Finish & send when ready.");
      voiceTimer = setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, 45000);
    } catch (error) {
      releaseMic();
      message(
        "signal-status",
        "Microphone unavailable: " + error.message,
        true,
      );
      syncSignal(
        "Microphone unavailable. Use the text controls or check permission.",
      );
    } finally {
      voicePending = false;
    }
  }
  function image(value) {
    return new Promise((resolve, reject) => {
      const url = safeMediaURL(value, location.origin);
      if (!url) return reject(Error("Unsupported image address"));
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(
          Error(
            "Saved image is unavailable. Check that its storage drive is mounted.",
          ),
        );
      img.src = url;
    });
  }
  function schedule(section) {
    if (section === "museum") {
      clearTimeout(museumTimer);
      if (!museumHold && museum.rows.length)
        museumTimer = setTimeout(() => moveArt(1), 30000);
    } else {
      clearTimeout(gypsyTimer);
      if (!gypsyHold && gypsy.rows.length)
        gypsyTimer = setTimeout(() => moveGypsy(1), 10000);
    }
  }
  async function moveArt(direction) {
    const row = museum.step(direction);
    if (!row) return;
    const epoch = ++museumEpoch;
    try {
      const img = await image(row.image);
      if (epoch !== museumEpoch || stopped) return;
      img.id = "museum-image";
      img.alt = row.title;
      img.hidden = false;
      $("museum-image").replaceWith(img);
      $("museum-empty").hidden = true;
      art = row;
      $("museum-title").textContent = row.title;
      $("museum-credit").textContent = [
        row.artist,
        row.date,
        row.medium,
        row.museum,
      ]
        .filter(Boolean)
        .join(" · ");
      $("museum-favorite").disabled = false;
      $("museum-favorite").textContent = row.favorite
        ? "Unfavorite"
        : "Favorite";
      room?.museum(img, row);
      message(
        "museum-status",
        museum.rows.length +
          " saved artworks · " +
          (museum.index + 1) +
          " / " +
          museum.rows.length,
      );
    } catch (error) {
      message("museum-status", error.message, true);
      room?.empty("museum", error.message);
    } finally {
      schedule("museum");
    }
  }
  async function moveGypsy(direction) {
    const row = gypsy.step(direction);
    if (!row) return;
    const epoch = ++gypsyEpoch;
    try {
      const img = await image(row.image);
      if (epoch !== gypsyEpoch || stopped) return;
      img.id = "gypsy-image";
      img.alt = row.title;
      img.hidden = false;
      $("gypsy-image").replaceWith(img);
      $("gypsy-empty").hidden = true;
      animation = row;
      $("gypsy-title").textContent = row.title;
      room?.gypsy(img, row, gypsyHold);
      message(
        "gypsy-status",
        gypsy.rows.length +
          " saved animations · " +
          (gypsyHold ? "holding this one" : "changes every ten seconds"),
      );
    } catch (error) {
      message("gypsy-status", error.message, true);
      room?.empty("gypsy", error.message);
    } finally {
      schedule("gypsy");
    }
  }
  function renderFilms() {
    const select = $("movie-choice");
    select.replaceChildren();
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = films.length ? "Choose a movie" : "No movies available";
    select.append(empty);
    films.forEach((row, i) => {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = row.title;
      select.append(option);
    });
    if (filmIndex >= 0) select.value = String(filmIndex);
  }
  function selectFilm(index) {
    const row = films[index],
      video = $("movie");
    if (!row) return;
    const stream = safeMediaURL(row.stream, location.origin);
    if (!stream)
      return message("theater-status", "Unsupported movie address", true);
    filmIndex = index;
    film = row;
    $("movie-choice").value = String(index);
    video.pause();
    video.src = stream;
    video.load();
    $("movie-play").textContent = "Play here";
    $("theater-title").textContent = row.title;
    room?.theater(video, row.title);
    message(
      "theater-status",
      "Ready: " +
        row.title +
        ". Press Play here. Browser preparation may take a moment.",
    );
  }
  function stepFilm(direction) {
    if (films.length)
      selectFilm((filmIndex + direction + films.length) % films.length);
  }
  async function playFilm() {
    if (!film) {
      if (films.length) selectFilm(0);
      else return message("theater-status", "Find a movie first.", true);
    }
    const video = $("movie");
    try {
      if (video.paused) {
        await video.play();
        $("movie-play").textContent = "Pause";
        message("theater-status", "Playing in this browser.");
      } else {
        video.pause();
        $("movie-play").textContent = "Play here";
        message("theater-status", "Paused.");
      }
    } catch (error) {
      message(
        "theater-status",
        "Playback did not start: " +
          error.message +
          ". The host may still be preparing this movie; try Play again.",
        true,
      );
    }
  }
  async function loadSection(section, query = "") {
    try {
      const data = await request(
        "/api/lounge/library?" + new URLSearchParams({ section, q: query }),
        { timeout: 65000 },
      );
      const rows = boundedRows(data.items);
      if (section === "museum") {
        museum.replace(rows);
        if (rows.length) await moveArt(museum.index < 0 ? 1 : 0);
        else {
          const text =
            "No saved artwork is available. Open Museum or mount the collection drive.";
          message("museum-status", text);
          $("museum-empty").textContent = text;
          room?.empty("museum", text);
        }
        $("museum-favorite").dataset.owner = data.owner;
      } else if (section === "gypsy") {
        gypsy.replace(rows);
        if (rows.length) await moveGypsy(gypsy.index < 0 ? 1 : 0);
        else {
          const text =
            "No saved GIFs are available. Mount the archive drive or sync Gypsy Astronaut on its owner.";
          message("gypsy-status", text);
          $("gypsy-empty").textContent = text;
          room?.empty("gypsy", text);
        }
      } else {
        films = rows;
        filmIndex = rows.findIndex((r) => r.id === film?.id);
        renderFilms();
        message(
          "theater-status",
          films.length
            ? films.length + " movies · choose one to watch here."
            : "No matching movies. Try another search or check the media host.",
        );
      }
    } catch (error) {
      message(
        section === "theater" ? "theater-status" : section + "-status",
        error.message,
        true,
      );
      room?.empty(section, error.message);
    }
  }
  async function libraries() {
    if (!authorized) return;
    message("connection", "Your private Fabric is connected.");
    await Promise.allSettled(
      ["museum", "gypsy", "theater"].map((section) => loadSection(section)),
    );
  }
  async function checkAuth() {
    clearTimeout(authTimer);
    if (stopped) return;
    try {
      const result = await request("/api/auth/status", { timeout: 10000 });
      if (result.authorized) {
        const first = !authorized;
        authorized = true;
        $("authorization").hidden = true;
        if (first) {
          await libraries();
          try {
            const response = await request(
              "/api/lounge/history?" + new URLSearchParams({ session }),
              { timeout: 8000 },
            );
            const rows = response.history || response.rows;
            if (Array.isArray(rows)) {
              history = rows
                .filter(
                  (r) =>
                    ["user", "assistant"].includes(r.role) &&
                    typeof r.content === "string",
                )
                .map((r) => ({
                  role: r.role,
                  text: r.content.split(
                    "\n\nCurrently visible in Fabric Lounge:",
                  )[0],
                }));
              renderHistory();
            }
          } catch {
            /* Conversation persistence still lives in Signal if this host has no history route. */
          }
        }
        return;
      }
      authorized = false;
      $("authorization").hidden = false;
      const code = String(result.pending?.code || "------");
      $("auth-code").textContent = code;
      $("auth-help").textContent =
        "On a trusted computer: lk fabric allow " + code + " trust";
      message(
        "connection",
        "Approve this headset once to enter your private collection.",
      );
    } catch (error) {
      message("connection", error.message, true);
    }
    authTimer = setTimeout(checkAuth, 2000);
  }
  const actions = {
    "museum-prev": () => moveArt(-1),
    "museum-next": () => moveArt(1),
    "museum-favorite": async () => {
      if (!art) return;
      const row = art;
      try {
        await request(
          "/api/museum?" +
            new URLSearchParams({
              target: $("museum-favorite").dataset.owner || "local",
            }),
          { value: { action: "favorite", id: row.id, value: !row.favorite } },
        );
        row.favorite = !row.favorite;
        $("museum-favorite").textContent = row.favorite
          ? "Unfavorite"
          : "Favorite";
        room?.museum($("museum-image"), row);
      } catch (error) {
        message("museum-status", error.message, true);
      }
    },
    "museum-hold": () => {
      museumHold = !museumHold;
      $("museum-hold").textContent = museumHold
        ? "Start slideshow"
        : "Hold artwork";
      $("museum-hold").setAttribute("aria-pressed", String(museumHold));
      schedule("museum");
    },
    "gypsy-prev": () => moveGypsy(-1),
    "gypsy-next": () => moveGypsy(1),
    "gypsy-hold": () => {
      gypsyHold = !gypsyHold;
      $("gypsy-hold").textContent = gypsyHold
        ? "Resume animations"
        : "Hold animation";
      $("gypsy-hold").setAttribute("aria-pressed", String(gypsyHold));
      if (animation) room?.gypsy($("gypsy-image"), animation, gypsyHold);
      schedule("gypsy");
    },
    "movie-prev": () => stepFilm(-1),
    "movie-next": () => stepFilm(1),
    "movie-play": playFilm,
    "movie-back": () => {
      if (Number.isFinite($("movie").duration))
        $("movie").currentTime = Math.max(0, $("movie").currentTime - 30);
    },
    "movie-forward": () => {
      if (Number.isFinite($("movie").duration))
        $("movie").currentTime = Math.min(
          $("movie").duration,
          $("movie").currentTime + 30,
        );
    },
    talk: talk,
    "stop-speaking": () => {
      window.speechSynthesis?.cancel();
    },
  };
  for (const [id, callback] of Object.entries(actions))
    $(id).onclick = () =>
      Promise.resolve(callback()).catch((error) =>
        message("connection", error.message, true),
      );
  $("ask-form").onsubmit = (event) => {
    event.preventDefault();
    ask($("question").value);
  };
  $("cancel-voice").onclick = () => {
    cancelRecording();
    message("signal-status", "Recording cancelled; nothing sent.");
  };
  $("new-conversation").onclick = () => {
    if (busy) return;
    cancelRecording();
    session = "lounge-" + crypto.randomUUID();
    saveSession();
    history = [];
    renderHistory();
    syncSignal("A fresh conversation. What is on your mind?");
    message("signal-status", "New conversation started.");
  };
  $("speak-replies").onchange = () => {
    if (!$("speak-replies").checked) window.speechSynthesis?.cancel();
  };
  $("movie-choice").onchange = (event) => {
    if (event.target.value !== "") selectFilm(Number(event.target.value));
  };
  $("movie-search").onsubmit = (event) => {
    event.preventDefault();
    loadSection("theater", $("movie-query").value);
  };
  $("movie").onloadedmetadata = () => {
    if (film) room?.theater($("movie"), film.title);
  };
  $("movie").onerror = () =>
    message(
      "theater-status",
      "Movie playback is unavailable or still preparing. Retry Play, or check this file in the projection room.",
      true,
    );
  $("movie").onended = () => {
    $("movie-play").textContent = "Play here";
    message("theater-status", "Movie ended.");
  };
  $("refresh-library").onclick = libraries;
  $("auth-retry").onclick = checkAuth;
  $("view-controls").onclick = () => {
    document.body.classList.add("controls-view");
    $("panels").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  $("view-room").onclick = () => {
    document.body.classList.remove("controls-view");
    $("stage").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  $("bookmark").onclick = async () => {
    try {
      await navigator.clipboard.writeText(bookmark);
      message(
        "connection",
        "Lounge address copied. Bookmark it in the headset browser.",
      );
    } catch {
      message("connection", "Bookmark this address: " + bookmark);
    }
  };
  try {
    const module = await import("./lounge-room.js");
    room = await module.createRoom($("scene"), {
      onAction: (id) => actions[id]?.(),
      status: (text) => message("room-status", text),
    });
    if (await room.supported()) {
      $("enter-vr").textContent = "Enter VR";
      $("enter-vr").disabled = false;
    } else {
      $("enter-vr").textContent = "VR needs a headset";
      message(
        "room-status",
        window.isSecureContext
          ? "Room preview · use a WebXR headset browser to enter VR."
          : "Use your private HTTPS address for VR and microphone access.",
      );
    }
    $("enter-vr").onclick = () =>
      room
        .enter()
        .catch((error) =>
          message("room-status", "Could not enter VR: " + error.message, true),
        );
    $("recenter").onclick = () => room.reset();
  } catch (error) {
    $("enter-vr").textContent = "Browser controls ready";
    message(
      "room-status",
      "3D preview unavailable: " +
        error.message +
        ". All collection and voice controls remain below.",
      true,
    );
  }
  await checkAuth();
  window.addEventListener("pagehide", () => {
    stopped = true;
    cancelRecording();
    clearTimeout(authTimer);
    clearTimeout(museumTimer);
    clearTimeout(gypsyTimer);
    window.speechSynthesis?.cancel();
    $("movie").pause();
    room?.dispose();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(museumTimer);
      clearTimeout(gypsyTimer);
      if (recorder) cancelRecording();
    } else {
      schedule("museum");
      schedule("gypsy");
    }
  });
}
if (typeof document !== "undefined")
  start().catch((error) => {
    const element = document.getElementById("connection");
    if (element)
      element.textContent = "Lounge could not start: " + error.message;
  });
