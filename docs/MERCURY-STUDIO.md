# Mercury Studio · Tape and Drums

Open **Tape · 4 tracks** or **Drums · 16 steps** in Mercury Mix. `lk studio`
opens Tape; `lk drums` opens Drums. `/studio` and `/drums` in Signal or Albert
open the same workspace. `lk mix --view tape --url` prints its local address.
Use the normal authenticated HTTPS Fabric page, or localhost, for browser audio.

Mix, Tape and Drums share one audio context and Main output. Changing views does
not stop a take or beat. You can start Tape recording, switch to Mix, perform,
and return to Tape to stop. No extra service or internet account is required.

## A first recording

1. Open Drums. Pattern A starts with a simple beat. Tap steps to change it; tap
   a voice name to audition. Play drums starts/stops the sequencer by itself.
2. Open Tape. Track 1 starts armed with **Record from: Drums**. Leave **Link drums
   to tape transport** checked and press **Record armed**. Tape and the beat start
   at the same audio-clock time.
3. Press **Stop tape**. The waveform and duration show the captured audio. Disarm
   Track 1, arm Track 2, choose another source, and record over the backing track.
4. **Undo last take** restores the previous audio, including overwritten sections.
   Press again to toggle the two versions. A later take/import replaces that undo.
5. **Save project** exports a `.mercury` file containing all four audio tracks,
   settings, four drum patterns and copied drum samples. Open project reopens it.

The current project is also saved in this browser's IndexedDB after changes and
completed takes. Keep a project file for durable storage, moving to another
browser/device, and backup. Browser projects are not automatically synchronized
across the Fabric. Opening a file preserves the prior project in local recovery;
Recover previous returns to it when browser storage is available.

## Tape controls

Each track has a name, record-arm, mute, solo, level, pan and **Space** reverb send.
Multiple tracks can record simultaneously. Armed tracks do not monitor their old
audio during recording, so recording Complete mix does not feed its own track
back into itself. Microphone input monitoring is off.

Sources: Drums; Mix deck A/B (after deck effects, before the crossfader); sample
pads; Complete mix (including other tape tracks, useful for a bounce); or an
explicitly connected microphone/audio interface. Empty decks/pads and an
unconnected microphone are reported before recording starts.

Stop retains the tape position; Rewind stops and returns to zero. The position
slider seeks while stopped/playing. Loop uses In/Out times in seconds; **One bar
here** sets a loop from the current position using the shared drum tempo. Loop
recording replaces that region on each pass. Recording does not stretch audio
or change the existing track speed when tempo changes.

The tape is bounded to **120 seconds per track**, or fewer seconds at unusually
high device sample rates, with a maximum of 5,760,000 stereo frames per track.
The displayed limit reflects this device. A take stops automatically at that
limit; an ordinary stop keeps it sooner. This is a small recorder, not a full DAW.

Import audio adds a file to one lane (48 MB file limit and the tape duration
limit). WAV beside a track exports its raw stereo audio. **Export tape WAV**
renders the recorded tracks with level, pan, mute/solo and Space settings. Live
Drums/Mix are included only if you recorded them onto Tape first; the existing
Mix recorder can still capture the full live master performance.

## Drums

Four voices—kick, snare, hat and percussion—have sixteen steps and independent
levels. Patterns A–D are separate banks. Copy to next bank copies the current
pattern and selects the next bank; Clear pattern clears only the current bank.
With transport linking on, recording an armed Drums source starts the beat in
time. Playing a recorded beat does not automatically double it with live drums;
a manually running drum pattern can follow tape playback.

Tempo ranges from 40–240 BPM. Swing lengthens the first step in each pair and
shortens the second, preserving the beat duration. Use deck tempo copies the
currently selected Mix deck's effective tempo.

Each voice can use its built-in sound or a copied, trimmed sample from one of
Mix's eight captured pads. Capture the pad first, then select it in the voice's
sound menu. Changing/clearing that Mix pad later does not alter the copied drum
sound. Built-in synthesis, playback, recording and project files all work offline.

## Input and recovery

Connect microphone prompts for browser permission only when pressed. Choose an
input and reconnect to change devices. Disconnect microphone stops its stream;
closing/reloading this page stops access. Headphones are recommended for vocal
recording; input monitoring remains off to avoid feedback.

A project opened on a different audio sample rate is resampled to the current
engine while preserving time. Oversized, malformed or non-finite audio data is
rejected. Saving/opening/exporting is blocked during recording. Stop and save
before closing the page: a take interrupted before Stop may not be in the local
recovery copy. Saved Mix sets and Studio projects are separate formats.


## MIDI performance

The existing MIDI Learn panel also maps Tape record/stop, play, stop and undo,
Drums start/stop, and each of the four drum voices. Connect and Learn exactly as
for Mix pads. Record uses the armed tracks and their chosen sources; microphone
permission is still explicit. Turning off MIDI does not stop a running tape take.
