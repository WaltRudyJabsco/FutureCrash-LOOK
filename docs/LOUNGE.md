# Fabric Lounge

`lk lounge` opens the Lounge hosted by Signal. `lk lounge --url` prints its
private HTTPS bookmark when Tailscale is running; `--host albert` selects Albert,
and `--local` opens the local desktop preview. Signal must be running on this
host for the shared chat. `/lounge` and `/vr` open the page from Signal or Albert.
Notes supports `[Lounge](look:lounge)` through the same command picker.

## First visit on Quest

Connect the Quest to your private Fabric network. A Tailscale-only address is
not reachable merely because both devices use the same Wi-Fi. One option is the
Tailscale Android client, installed from its official package source on a Quest
configured for sideloading; Horizon OS compatibility needs checking on the
actual headset. The Lounge command does not enable Funnel or public access.

Open the HTTPS bookmark in the headset browser. An unfamiliar browser displays
a six-digit code. From a trusted Fabric terminal, run `lk fabric allow CODE trust`
(or `once` for a temporary session). Approval uses the existing scoped HttpOnly
endpoint cookie. Bookmark the plain `/lounge` URL; it contains no ticket or secret.

Choose **Enter VR** when WebXR is available. The room uses the headset's tracked
view and controller pointing rays; aim at a button and squeeze the trigger.
There is no forced walking or joystick movement. The headset menu leaves VR.
**Controls** provides large browser controls, and **Room** restores the preview.
Drag the desktop preview to look around; Reset preview restores its direction.

## The walls

- **Museum:** saved, locally available artwork, title and artist information,
  previous/next and Favorites. The initial order is shuffled. Slideshow is
  opt-in and changes every thirty seconds. The full Museum remains one link away.
- **Gypsy Astronaut:** saved original GIFs; shuffled order, previous/next and Hold.
  Each stays for ten seconds; the room updates its animated image texture without
  reloading the page. A missing collection has a useful offline message.
- **Theater:** search the owner's videos, choose one and play it in this browser.
  The same video feeds the room screen. Play/pause and thirty-second seeking are
  available in the room. Watching here does not broadcast or alter a shared
  Theater showing. Open Projection room for existing tickets and channel controls.
- **Signal:** the host's existing Signal engine and session history, with the
  currently selected artwork/movie supplied as visible context. Follow-ups use
  that conversation; no second model or independent task state is created.

Libraries are fetched independently. An unavailable owner does not prevent the
other walls or Signal from working. Museum/Gypsy content stays on its existing
configured drive. The Lounge never starts archive downloads or imports by itself.

## Voice

Press **Talk to Signal** to request microphone access. Press **Finish & send**
to stop; a recording stops automatically after 45 seconds. Cancel discards it.
A bounded recording goes to the hosting node's existing local transcription
engine, then its text goes to Signal. The temporary audio file is deleted.
Microphone input is not monitored or automatically kept in Notes or the library.

The host needs ffmpeg and the existing `lk transcribe` setup. Runtime presence
alone does not prove the model is downloaded; an actual transcription is the
readiness check. A decoder/transcription failure is shown and nothing is sent
to Signal. Typed questions remain available. Browser speech synthesis can read
answers aloud when enabled; Stop speaking silences it.

## Deployment and dependencies

Signal and Albert install identical immutable Lounge assets. The public shell
contains no library data. Every data, speech and chat API requires the existing
`lo.use` authorization and POSTs reject foreign origins. Media uses the existing
authenticated image/stream routes, including range support and preparation.
No credentials, node names or storage paths are compiled into the application.

Three.js 0.180.0 is bundled locally under MIT, including its license. The module's
relative core import is renamed to the installed filename; no CDN is needed.
Headset hardware validation is separate from browser and service tests.
