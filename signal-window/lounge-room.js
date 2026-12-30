/* Spatial presentation only. Library, voice and playback stay in lounge.js. */
import * as THREE from "./lounge-three.module.js";
const COLORS = {
  background: 0x0c141d,
  wall: 0x192630,
  ink: "#eee9dc",
  brass: "#d2b77c",
  muted: "#afbec7",
};
const ROOM_SCALE = { wallHeight: 4.3, radius: 5.8, seatZ: 3.4, eyeHeight: 1.6 };
function textPanel(title, body, width = 1024, height = 320) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d"),
    texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const update = (heading, text) => {
    ctx.fillStyle = "#14212b";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = COLORS.brass;
    ctx.font = "600 30px system-ui";
    ctx.fillText(String(heading).slice(0, 65), 34, 49);
    ctx.fillStyle = COLORS.ink;
    ctx.font = "28px system-ui";
    const lines = [];
    let line = "";
    for (const word of String(text || "").split(/\s+/)) {
      if (ctx.measureText(line + " " + word).width > width - 68 && line) {
        lines.push(line);
        line = word;
      } else line += (line ? " " : "") + word;
    }
    if (line) lines.push(line);
    const maximum = Math.floor((height - 90) / 38);
    lines
      .slice(0, maximum)
      .forEach((value, i) =>
        ctx.fillText(
          value + (i === maximum - 1 && lines.length > maximum ? "…" : ""),
          34,
          100 + i * 38,
        ),
      );
    texture.needsUpdate = true;
  };
  update(title, body);
  return { texture, update };
}
export async function createRoom(container, { onAction, status }) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(COLORS.background);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local-floor");
  container.append(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(65, 1, 0.05, 50);
  // WebXR replaces the camera pose; its parent preserves the seated room origin.
  const seat = new THREE.Group();
  seat.position.z = ROOM_SCALE.seatZ;
  scene.add(seat);
  seat.add(camera);
  camera.position.set(0, ROOM_SCALE.eyeHeight, 0);
  camera.lookAt(0, 1.7, -2);
  const buttons = [],
    panels = [],
    temporaryMatrix = new THREE.Matrix4(),
    raycaster = new THREE.Raycaster(),
    pointer = new THREE.Vector2(),
    hits = [];
  const material = (color) =>
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  const mesh = (geometry, mat, parent = scene) => {
    const m = new THREE.Mesh(geometry, mat);
    parent.add(m);
    return m;
  };
  const floor = mesh(
    new THREE.CircleGeometry(ROOM_SCALE.radius, 64),
    material(0x17212a),
  );
  floor.rotation.x = -Math.PI / 2;
  const rim = mesh(new THREE.RingGeometry(5.5, 5.54, 64), material(0x806d43));
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.005;
  for (const [x, z, yaw] of [
    [0, -4.8, 0],
    [-5, 0, Math.PI / 2],
    [5, 0, -Math.PI / 2],
  ]) {
    const wall = mesh(
      new THREE.PlaneGeometry(10, ROOM_SCALE.wallHeight),
      material(COLORS.wall),
    );
    wall.position.set(x, ROOM_SCALE.wallHeight / 2, z);
    wall.rotation.y = yaw;
  }
  // Fixed, low-contrast lights give depth without particles or artificial movement.
  for (let i = 0; i < 12; i++) {
    const lamp = mesh(
      new THREE.SphereGeometry(0.018, 6, 6),
      material(0x8c794d),
    );
    lamp.position.set(-4.4 + i * 0.8, 3.5, -4.7);
  }
  function group(x, y, z, yaw = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    scene.add(g);
    return g;
  }
  function plane(g, width, height, y = 0) {
    const p = mesh(
      new THREE.PlaneGeometry(width, height),
      material(0x080f15),
      g,
    );
    p.position.y = y;
    return p;
  }
  function label(g, title, body, width = 2.8, height = 0.65, y = -1.4) {
    const panel = textPanel(title, body);
    const p = mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        map: panel.texture,
        side: THREE.DoubleSide,
      }),
      g,
    );
    p.position.set(0, y, 0.025);
    panels.push(panel);
    return panel;
  }
  function button(g, action, text, x, y, width = 0.85) {
    const panel = textPanel(text, "", 512, 110);
    const m = mesh(
      new THREE.PlaneGeometry(width, 0.24),
      new THREE.MeshBasicMaterial({ map: panel.texture }),
      g,
    );
    m.position.set(x, y, 0.07);
    m.userData.action = action;
    buttons.push(m);
    return { set: (text) => panel.update(text, ""), mesh: m };
  }
  const museum = group(-3.15, 2.1, -0.75, 0.63),
    art = plane(museum, 2.65, 2.2),
    artLabel = label(
      museum,
      "MUSEUM",
      "Choose an artwork from the controls.",
      3.05,
      0.65,
      -1.5,
    );
  const frame = mesh(
    new THREE.PlaneGeometry(2.78, 2.33),
    material(0x8a754c),
    museum,
  );
  frame.position.z = -0.015;
  button(museum, "museum-prev", "Previous", -0.96, -1.82, 0.9);
  button(museum, "museum-next", "Next", 0, -1.82, 0.9);
  const favorite = button(
    museum,
    "museum-favorite",
    "Favorite",
    0.96,
    -1.82,
    0.9,
  );
  const gypsy = group(3.15, 2.1, -0.75, -0.63),
    gif = plane(gypsy, 2.65, 2.2),
    gifLabel = label(
      gypsy,
      "GYPSY ASTRONAUT",
      "Your saved moving-image collection.",
      3.05,
      0.65,
      -1.5,
    );
  button(gypsy, "gypsy-prev", "Previous", -0.96, -1.82, 0.9);
  const hold = button(gypsy, "gypsy-hold", "Hold", 0, -1.82, 0.9);
  button(gypsy, "gypsy-next", "Next", 0.96, -1.82, 0.9);
  const theater = group(0, 2.6, -4.68),
    screen = plane(theater, 5.5, 3.09),
    filmLabel = label(
      theater,
      "FABRIC THEATER",
      "Choose a movie. Playback stays in this headset.",
      5.4,
      0.55,
      -1.91,
    );
  button(theater, "movie-prev", "Previous film", -2, -2.35, 1.12);
  const play = button(
    theater,
    "movie-play",
    "Play / pause",
    -0.73,
    -2.35,
    1.12,
  );
  button(theater, "movie-next", "Next film", 0.55, -2.35, 1.12);
  button(theater, "movie-back", "Back 30s", 1.8, -2.35, 1.12);
  const signal = group(0, 0.72, 0.25),
    signalLabel = label(
      signal,
      "SIGNAL",
      "Ask about what you see, or follow a thought.",
      2.8,
      0.66,
      0,
    );
  const talk = button(signal, "talk", "Talk to Signal", -0.72, -0.48, 1.35);
  button(signal, "stop-speaking", "Quiet", 0.72, -0.48, 1.35);
  let artTexture = null,
    gifTexture = null,
    videoTexture = null,
    gifImage = null,
    lastGifPaint = 0,
    disposed = false;
  const gifCanvas = document.createElement("canvas"),
    gifContext = gifCanvas.getContext("2d");
  function fit(p, width, height, maxWidth, maxHeight) {
    const ratio = width / Math.max(height, 1);
    p.scale.set(1, 1, 1);
    const size =
      ratio > maxWidth / maxHeight
        ? [maxWidth, maxWidth / ratio]
        : [maxHeight * ratio, maxHeight];
    p.geometry.dispose();
    p.geometry = new THREE.PlaneGeometry(...size);
  }
  function intersect(controller) {
    temporaryMatrix.identity().extractRotation(controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(temporaryMatrix);
    hits.length = 0;
    raycaster.intersectObjects(buttons, false, hits);
    return hits[0]?.object;
  }
  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    seat.add(c);
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 0, -7),
    ]);
    const ray = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: 0xd2b77c }),
    );
    c.add(ray);
    c.addEventListener("selectstart", () => {
      const target = intersect(c);
      if (target) onAction(target.userData.action);
    });
    return c;
  });
  let dragging = null,
    moved = false;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    if (renderer.xr.isPresenting) return;
    dragging = {
      x: e.clientX,
      y: e.clientY,
      yaw: camera.rotation.y,
      pitch: camera.rotation.x,
    };
    moved = false;
    renderer.domElement.setPointerCapture(e.pointerId);
  });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (!dragging || renderer.xr.isPresenting) return;
    const dx = e.clientX - dragging.x,
      dy = e.clientY - dragging.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
    if (moved) {
      camera.rotation.order = "YXZ";
      camera.rotation.y = dragging.yaw - dx * 0.004;
      camera.rotation.x = THREE.MathUtils.clamp(
        dragging.pitch - dy * 0.004,
        -0.5,
        0.5,
      );
    }
  });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!dragging) return;
    dragging = null;
    if (moved) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      (-(e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    hits.length = 0;
    raycaster.intersectObjects(buttons, false, hits);
    if (hits[0]) onAction(hits[0].object.userData.action);
  });
  renderer.domElement.addEventListener(
    "pointercancel",
    () => (dragging = null),
  );
  const resize = () => {
    const w = container.clientWidth,
      h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  renderer.xr.addEventListener("sessionend", () => {
    camera.position.set(0, ROOM_SCALE.eyeHeight, 0);
    camera.rotation.set(0, 0, 0);
    status("VR ended. Your room and controls are still here.");
  });
  renderer.setAnimationLoop((time) => {
    if (disposed || (document.hidden && !renderer.xr.isPresenting)) return;
    if (gifImage && time - lastGifPaint > 40) {
      lastGifPaint = time;
      gifContext.drawImage(gifImage, 0, 0, gifCanvas.width, gifCanvas.height);
      gifTexture.needsUpdate = true;
    }
    if (renderer.xr.isPresenting)
      for (const c of controllers) {
        const target = intersect(c);
        c.children[0].material.color.set(target ? 0x8dc4e5 : 0xd2b77c);
      }
    renderer.render(scene, camera);
  });
  return {
    async supported() {
      return !!(
        window.isSecureContext &&
        navigator.xr &&
        (await navigator.xr.isSessionSupported("immersive-vr"))
      );
    },
    async enter() {
      if (renderer.xr.isPresenting) return renderer.xr.getSession().end();
      const session = await navigator.xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
      });
      await renderer.xr.setSession(session);
      status(
        "Point at a room button and squeeze the trigger. Use the headset menu to leave VR.",
      );
    },
    reset() {
      if (renderer.xr.isPresenting) return;
      camera.position.set(0, ROOM_SCALE.eyeHeight, 0);
      camera.rotation.set(0, 0, 0);
    },
    museum(image, row) {
      artTexture?.dispose();
      artTexture = new THREE.Texture(image);
      artTexture.colorSpace = THREE.SRGBColorSpace;
      artTexture.needsUpdate = true;
      art.material.map = artTexture;
      art.material.color.set(0xffffff);
      art.material.needsUpdate = true;
      fit(art, image.naturalWidth, image.naturalHeight, 2.65, 2.2);
      artLabel.update(
        row.title,
        [row.artist, row.date, row.medium].filter(Boolean).join(" · "),
      );
      favorite.set(row.favorite ? "Unfavorite" : "Favorite");
    },
    gypsy(image, row, held) {
      gifImage = image;
      const ratio = image.naturalWidth / Math.max(image.naturalHeight, 1);
      gifCanvas.width = Math.min(1024, image.naturalWidth);
      gifCanvas.height = Math.round(gifCanvas.width / ratio);
      gifTexture?.dispose();
      gifTexture = new THREE.CanvasTexture(gifCanvas);
      gifTexture.colorSpace = THREE.SRGBColorSpace;
      gif.material.map = gifTexture;
      gif.material.color.set(0xffffff);
      gif.material.needsUpdate = true;
      fit(gif, image.naturalWidth, image.naturalHeight, 2.65, 2.2);
      gifLabel.update("GYPSY ASTRONAUT", row.title);
      hold.set(held ? "Resume" : "Hold");
    },
    theater(video, title) {
      if (!videoTexture) {
        videoTexture = new THREE.VideoTexture(video);
        videoTexture.colorSpace = THREE.SRGBColorSpace;
        screen.material.map = videoTexture;
        screen.material.color.set(0xffffff);
        screen.material.needsUpdate = true;
      }
      filmLabel.update("FABRIC THEATER", title);
      if (video.videoWidth)
        fit(screen, video.videoWidth, video.videoHeight, 5.5, 3.09);
    },
    signal(text, recording = false) {
      signalLabel.update("SIGNAL", text);
      talk.set(recording ? "Finish & send" : "Talk to Signal");
    },
    empty(section, text) {
      ({ museum: artLabel, gypsy: gifLabel, theater: filmLabel })[
        section
      ]?.update(section.toUpperCase(), text);
    },
    dispose() {
      disposed = true;
      observer.disconnect();
      renderer.setAnimationLoop(null);
      renderer.dispose();
      artTexture?.dispose();
      gifTexture?.dispose();
      videoTexture?.dispose();
      for (const p of panels) p.texture.dispose();
    },
  };
}
