# Mercury Mix

Run `lk mix`, or `/mix` in Signal or Albert. You can also open `/mix` on
an existing Signal or Albert browser address. It uses that host’s normal
Fabric access controls. `lk mix --host signal --url` prints the local address.

Start with **Demo set**, then press Play on each deck. These two original
loops are built into the instrument, so no library or internet is required.
Sound plays on the device running the browser; it does not start the Fabric
music player or change anyone else’s queue.

## Your hands

The crossfader is shared. Choose **ZXCV** for your left hand or **M , . /** for
your right hand. Both layouts move the same fader from left to right; pressing
adjacent keys together gives an intermediate position. Choose a smooth blend
or sharp cut, latch on release or close the selected deck, and optionally
reverse the fader. Platter hand and fader hand are independent.

- **1 / 2:** select a deck.
- **Space:** play or pause that deck.
- **Backspace:** pause and return to the main cue.
- **← / →:** momentarily nudge the selected deck slower / faster.
- **Shift-R:** reverse; **B:** slip mode.
- Drag a record to scratch. Touchscreens support independent pointers on both
  records. Scroll over a record to nudge; hold **Shift-T** while scrolling to scratch.
- Drag the overview waveform to seek. Set hot cues with the four cue buttons;
  Shift-click a cue to clear it, or tap **Erase cue** then the one hot cue or
  scratch mark to erase. Erase switches off after one slot; tap it again to
  cancel. **Clear cues** still clears all four on that deck.

Trackpads supply browser scroll events, rather than separate physical left
and right touch zones. Keyboard shortcuts leave typing fields alone.
On phones, switch the visible deck with the deck selector; the shared fader
stays within reach. Controls also offers a paper finish and a deck-order swap.

## Mixing

Each deck has vinyl rate, an estimated beat grid, tap tempo, Beat 1, hot cues,
beat loops, three-band EQ, a combined low/high-pass filter, echo and channel
level. Sync aligns tempo and beat phase to the other deck. Adjust the estimate
with tap tempo, BPM and Beat 1 when necessary. **Vinyl rate changes pitch as
well as speed**; this version does not claim pitch-preserving time stretch.

The Fabric crate searches available music across the full catalog and pages
through results. Audio comes through the host’s existing media routes. You
can also select or drop local audio files; they stay in this browser.

For bounded device memory, each track must be under eight minutes and 48 MB.
Some formats depend on browser decoder support; MP3, M4A and WAV are good
starting points. Two decks are decoded into local PCM for responsive scratch
and reverse playback. Original files are never modified.

## Keep a session

**Save set** downloads a small JSON file with the track references, positions,
cues, grid, loops, effects and playing preferences. **Open set** restores
paused decks. Local audio files must be selected again because the set does
not embed or upload their audio.

**Record mix** captures the stereo mixed output locally, including EQ and
effects. Stop recording to download it; browser support determines WebM/Opus
or MP4 format. Output mute affects monitoring, not the recording. Recordings
stop after 30 minutes. No microphone permission is needed.

AudioWorklet needs a trusted HTTPS Fabric address or localhost. An insecure
remote HTTP address can browse the crate but cannot enable this audio engine.
The assistant’s `mix_library` tool finds real track references and the launch
command; it does not pretend to operate a browser session remotely.

## Preview and spring-return playing

**Listen A / Listen B** selects records for the cue bus before the crossfader.
**Cue → main mix** blends that preview with the master in your headphones, and
**Headphone level** controls it independently. Press Play on the deck you want
to audition; a closed crossfader keeps it out of the main mix.

Choose **Preview here** to hear that bus instead of the main output on a single
device. A private simultaneous headphone feed needs another physical output:
use **Choose headphones output** where supported by the browser, leaving main
on your system output, or use **Split cable** with a DJ splitter (mono main on
left, mono cue on right). Choosing the same physical output for both will mix
them audibly. Unsupported browsers explain that limitation without requesting
microphone access. Output device routing is session-only, never silently
restored. Cue audio never enters a recording; recording remains stereo even
when monitoring uses a split cable.

**On key release → Return to deck A** makes the fader spring back to A after
all fader keys are released. With the left-hand layout, hold V for B, use X/C
for intermediate blends, then release for A. **Return to deck B** reverses the
resting deck. **Stay where I leave it** is the original latch behavior;
**Silence selected deck** closes the deck selected with 1/2.

**Dub space** on either deck adds a filtered repeating echo and a stereo reverb
space. Tap again to disengage; Reset EQ / FX also clears it. Saved sets retain
the deck’s dub setting and spring-return preference.

## Scratch Moves: play phrases from a marked sound

This mode treats the keyboard as a performance instrument. The starter bank
contains twelve playable interpretations of named scratch techniques, built
from record-position curves and timed cuts. They use the loaded track’s PCM;
there are no canned scratch sound effects. Technique names draw on
[School of Scratch’s demonstrations](https://studioscratches.com/scratch-techniques-demo-video/).
The patterns are stylized approximations, not a substitute for the articulation
of a turntablist.

1. Play the backing track on one deck and leave the crossfader on that side.
2. Select the other deck with **1/2** or its deck button. Load a useful sound,
   seek to it, and press **Mark sound here**. The mark is its main cue, retained
   in saved sets. **Hear marked sound** auditions that segment.
3. Tap a pad or key for one phrase. Hold to repeat; release finishes the current
   phrase. Roll between keys to change moves. **Escape / Stop moves** cancels.

| Key | Move |
| --- | --- |
| A | Baby |
| S | Forward cut |
| D | Reverse cut |
| F | Stab |
| G | Chirp |
| H | Transformer |
| J | One-click flare |
| K | Two-click flare |
| L | Tear |
| ; | Scribble |
| Q | Crab-style cuts |
| W | Echo scratch |

Phrase timing starts from the other playing deck’s tempo, or the selected
deck’s tempo when the other is paused. Intricate motions get additional time
to keep audible record speed controlled. Launch remains immediate rather than
waiting for a beat grid.

**Sound length** selects more of the marked sound and stretches the gesture
proportionally: one second of source makes a phrase four times as long as a
quarter-second selection, at the same scratch speed. It does not squeeze a
larger selection into a fixed interval and raise its pitch.

**Scratch pace** ranges from Gentle (0.5×) through Natural (1×) to Sharp (1.5×).
It changes subsequent gesture speed and duration independently of either
track’s playback tempo. Natural keeps audible peaks near normal vinyl speed;
rounded acceleration and reversals let a stroke move through slower and faster
motion. Faster motion still raises pitch, as real scratching does. The setting
is remembered and included in saved sets.

During a phrase, the selected deck is opened over the existing mix without
moving the main crossfader or interrupting the backing deck. On completion,
its original channel level is restored. A paused scratch deck returns to its
cue. A playing deck with **Slip on** rejoins its uninterrupted timeline; with
**Slip off**, playback continues from the manipulated location. Changing
selected decks, opening Controls or losing window focus cancels the move to
prevent a held note from getting stuck.

**ZXCV / M , . /** controls the crossfader in either keyboard mode. Choose the active bank with Fader hand under Mixer / headphones. Manual fader mode disables the letter-triggered scratch moves; the on-screen scratch pads remain playable.
Touching the fader during a scratch phrase takes manual control, so you can cut it in and out. Holding a fader key before triggering a move also keeps it under manual control.

## Compact console, record crate and sample pads

The main surface keeps smaller working records, transport, scratch moves,
sixteen sample pads and a fixed crossfader together. Open a deck’s **Grid · cues ·
loops · effects** to adjust its advanced controls. **Mixer / headphones** opens
output, cue monitoring and fader preferences; **Controls** holds the detailed
explanations. Records still rotate and support direct dragging.

**Record crate** opens an album-cover picker. It groups albums across the full
available catalog before paging, rather than taking only the first page of
tracks. Search by artist or album, open an album, and load a track onto A or B.
**All tracks** keeps a conventional song search. Missing artwork has a readable
cover placeholder; sources and files remain in their existing locations.

For the sampler, choose **Record from** (selected deck, A, B or microphone), then **hold an empty pad**.
Release to keep the captured slice, up to eight seconds. **E R T Y U I O P**
triggers pads 1–8 in both keyboard modes, independently of scratch and fader
keys. Holding a playback key does not repeatedly fire it; tap again to
retrigger. Empty-pad keys give a prompt and never start recording. A quick tap captures
a short minimum slice. Tap a loaded pad to replay it; hitting it again retriggers
that pad. **Shift-click** clears a pad. On touchscreens, tap **Erase pad**, then
the pad to clear. **Stop pads** stops sample playback and finishes any capture.

Pads capture the selected deck before EQ/effects and independently of the
crossfader. Their playback goes into the master output and mix recording,
with a separate Pad level control. To record a microphone or audio interface,
open **Microphone / load sounds**, choose an input and explicitly **Connect
microphone**. Live monitoring stays off to avoid feedback. Disconnect when
finished. Changing the input or losing the device cancels its unfinished sample.
Silent captures leave the pad empty with an explanation.

The sixteen pads form a 4×4 performance grid. All support MIDI and touch;
the first eight keep their existing keyboard shortcuts. **Load audio sample**
puts a local drum hit or other sound into the chosen empty pad (48 MB file
limit; first eight seconds). Erase an occupied pad before replacing it. Trim
loaded or captured audio as usual. Choose **Sample pads** as a Tape input to
record a live performance. All sixteen pads can also supply the drum sequencer.

Samples persist locally in this browser’s IndexedDB, separately from set JSON;
they are not uploaded or synchronized to other browsers. If local saving is
unavailable, the interface reports session-only storage. Clearing a pad removes
its local sample. Set files continue to save deck references and controls.

Open **Trim a sample**, choose a pad, and adjust **Start / End**, then
**Audition**. Trimming is non-destructive and saved in this browser. Running
audio starts before the pad UI refresh; browser/device output latency still
applies.

In the record crate, **Play / Stop** auditions a track without loading either
deck. Only one preview plays at a time. The preview strip includes seek and
volume controls and stays available while browsing. Loading a deck, closing the
crate, or leaving the page stops preview playback. Auditions use the selected separate headphones output when enabled under
**Mixer / headphones**; otherwise they use the browser's normal output.
Changing that choice also moves a playing preview, without rerouting the main
mix. Auditions stay outside mix recordings. Browsers without separate output
selection retain the normal-output preview.

### Scratch Lab

Open **Scratch Lab** beside Stop moves. A score has two linked lanes: record
position over the selected sound, and the fader level held until the next point.
The audio engine rounds record acceleration between those control points.
Click to add points, drag to reshape them, or expand **Edit precise points**.
Start with any factory move; saving creates a browser-local custom copy. Assign
one of the existing scratch keys to replace that pad, or leave it unassigned and
audition from the Lab. Removing the custom move restores the factory key.

**Audition move**, **Loop audition**, and **Audition edits** use the selected
deck's marked sound and Sound length. Timing can be beat-paced or a fixed number
of seconds; the global Scratch pace still applies. Intricate beat-paced moves
may stretch to keep their audible motion natural. **Honor slip / return paused cue**
uses the deck’s Slip setting for a playing deck and returns a paused deck to its
cue; untick it to retain the scratched location even when Slip is on. Closing the Lab stops its audition.

**Record platter + fader** closes the Lab for a short, roughly six-second
performance sketch. Manipulate the selected platter and crossfader, then use
**Finish gesture**. Keep movement inside a two-second source window. Capture
records control positions, not microphone audio, and can be refined afterward.
Up to 32 custom moves (80 points each) stay in the current browser. Export/import
a JSON bank to move them elsewhere; imports arrive without shortcut assignments.

### Main and cue outputs

**Mixer / headphones** includes separate **MAIN OUT** and **CUE OUT** selectors,
short test tones, and **Refresh devices**. Main uses the audio context's output;
cue uses its existing separate player. Master and headphone level remain
independent, and crate preview follows cue when enabled, otherwise MAIN.
No test tone enters the master recording. Device changes refresh the list
without polling. A disconnected MAIN returns to the system default; a missing
CUE stops cue and crate preview. Output authorization stays with the browser;
no microphone access is requested. Unsupported controls are disabled while
system-output playback remains available. AirPlay appears only if the browser
exposes it as an output device. Device choices are session-local.

### Human feel and four scratch marks

**Human feel** adds subtle changes to motion timing, travel and audible level.
It defaults to 3%, caps at 5%, and can be set to 0% for exact repetition. Closed
cuts, stationary holds, phrase length and the selected sound boundary remain
intact. Repeated phrases pick another precomputed curve; the audio thread does
not allocate new curves or depend on browser timers. Factory and custom moves
are preserved; variation is applied only when played.

The four **Scratch marks** share their positions with that deck's four hot cues.
Click an empty slot to save the current position. Click a filled slot to select
its sound without starting playback. **Mark sound here** updates the selected
slot, whether playing or paused. Each slot remembers its Sound length; Shift-click
clears it. The existing hot-cue buttons still jump/play when activated, and also
select that location for scratching. **Save set** keeps the four marks, lengths,
and selection with the deck.

Both waveforms show the selected sound window and its numbered start marker.
Drag either waveform to seek. Drag inside the highlighted window to move that
scratch mark, or Shift-drag anywhere to place it directly. The larger waveform
holds its viewport still during a drag, then recenters. Arrow keys seek; Shift
with an arrow marks a new location. Selecting a mark does not start the deck.

### USB MIDI controllers

Open **MIDI → Enable MIDI**, approve the browser's MIDI request, and select the
input. The controller connects to the machine running the browser, even if
another Fabric node hosts Mercury Mix. Choose an action, press **Learn another trigger**, then
hit a pad/key. For the crossfader, learn a knob or fader sending MIDI CC.

Learnable actions include all scratch keys (including custom Lab assignments),
sixteen sample pads, deck selection, four scratch marks, and selected-deck
play/pause, **Dub Space**, **Slip**, and **Reverse**. **Cycle sound length** steps
through the available lengths and updates the selected scratch mark. Button-only
controllers can use **Crossfader · deck A / center / deck B**, alongside CC faders. Scratches play one full phrase per pad hit by default; **Hold pads
to repeat scratches** adds note-off-controlled repeats. Sample hits retrigger
one-shots. Hold an **empty sample pad’s learned MIDI note** while the selected
deck plays to record; release to keep up to eight seconds, just like the pointer.
Learning consumes the assigning hit and never records. Disabling or disconnecting
MIDI, changing inputs, or losing focus cancels an unfinished MIDI capture. MIDI channel is part of the
mapping, so another channel does not accidentally trigger the same action.

**Named mapping banks:** use the name field in MIDI to create an empty bank,
duplicate the current bank, rename or delete one. Learning updates the active
bank. Use **MIDI bank** or **Next bank** in the main Mix view to switch during a
performance; held notes release first. Each bank keeps separate controller
profiles, so the same hardware pad can trigger a scratch in one bank and a drum
sample in another. MIDI setup exports and complete projects include all named
banks and the selected bank. Older setup files open as a Default bank. Browser
storage keeps banks on this site; no device permission is enabled by loading one.

Mappings are browser-local per controller name/manufacturer. They restore after
choosing that controller again; access is never requested or enabled on page
load. Switching inputs, disabling, disconnecting, losing focus, or receiving
All Notes Off cancels held MIDI scratches/captures without starting playback or
stopping the main deck. Each action can have several triggers: learn it on
additional notes or channels to keep them all. Relearning the same physical
trigger changes only that trigger. **Remove** on a mapping row deletes just that
assignment; **Clear action triggers** removes all assignments for the selected
action. Multiple triggers survive named bank changes, MIDI exports and complete
projects. MIDI input requires browser Web MIDI
support on HTTPS or localhost; no microphone, MIDI output, SysEx, clock sync or
device reprogramming is requested. Controller-specific hardware testing still
requires connecting and playing the controller.


### Release a scratch into playback

**On scratch release → Play forward at 1×** holds the move until you release
its key, pointer or MIDI note, then immediately plays forward from the scratched
position at normal speed. It resets that deck’s pitch and reverse state. MIDI
scratches automatically use note-off in this mode; the repeat checkbox need not
be checked. **Toggle scratch release: finish / play** can itself be MIDI-learned.
The default **Finish phrase** behavior and all twelve scratch shapes remain.
Scratch Lab’s one-phrase audition always finishes its phrase.


### Clear one cue without losing the others

**Erase cue** sits beside **Clear cues** on each deck and beside the four scratch
marks. Arm it, then tap the unwanted slot. Its hot cue and scratch mark share one
position, so both views clear that slot and its saved sound length. The other
three stay intact. Erasing does not seek or start playback, and the next tap
returns to normal cue behavior. Changing decks cancels an armed erase.

MIDI Learn also offers **Erase cue · arm / cancel selected deck** (follow with a
mapped scratch mark) and **Clear selected scratch mark** for direct removal of
the current slot. Shift-click remains available for mouse users.


### Optional pad view and controller labels

**Pad grid 3 × 4** in the Scratch moves header switches both banks to three
columns and four rows on desktop, tablet and phone. All twelve scratch moves
remain in their existing order with their keyboard letters. The sample bank
keeps eight real slots; four dashed spaces complete the grid and do nothing.
Toggle off for the usual compact layout. This is remembered in this browser and
in saved sets; switching layouts does not remap keys or interrupt audio.

Before MIDI Learn, optionally fill **Controller button label**, for example
“A · 4” or “B · 7”. That label appears on the mapped scratch/sample pad and in
the mapping list. With no label, the pad shows channel and note number. Labels
remain after reconnecting; relearn an action to update its label. These are your
names for the hardware, not automatic detection of the controller’s active bank.

**Mark sound here** is MIDI-learnable too. It saves the selected deck’s current
position into its selected scratch-mark slot, exactly like the onscreen button.

## Tape and Drums

The **Tape · 4 tracks** and **Drums · 16 steps** tabs open Mercury Studio in the
same audio engine. Record decks, pads, drums or an explicitly connected input;
overwrite a section, undo a take, and save a portable project with its audio.
Start with `lk studio` or `lk drums`. See [Mercury Studio](MERCURY-STUDIO.md).

## Velocity and standalone use

MIDI Learn now includes **Velocity sensitivity** (default 75%). Softer hits
reduce scratch travel and attack while preserving phrase duration, fader cut
timing and the selected Human feel. Samples and drum voices respond in level,
without pitch or trim changes. Set sensitivity to Off for the old fixed strength;
keyboard and pointer hits retain full strength. Last hit displays the raw MIDI
velocity, useful for checking controllers that transmit a fixed value. The
setting is saved independently of controller mappings and human variation.

Build a shareable standalone edition with:

```sh
python3 tools/package_mercury_mix.py
```

This produces `artifacts/releases/Mercury-Mix-Standalone.zip`. Unzip it and use
the included Mac/Windows launcher, or run `python3 serve.py`. Python 3 is the
only launcher requirement; no extra packages, Fabric or account are needed.
The server binds only to this computer. Alternatively host the extracted
`index.html`, `assets/`, and `README.txt` on an HTTPS static site, including
under a subdirectory. Opening the HTML directly with `file://` is unsupported.

The package contains the same Mix, Tape, Drums, MIDI, Scratch Lab and original
demos. Add audio files supplies local music; remote Fabric catalog controls
are hidden and no catalog API is requested. Local audio is not uploaded.
Projects/recovery/mappings remain browser-local. Mix sets still reference
local files (select those files again after opening); Tape projects contain
their recorded audio. Fabric tracks in imported Mix sets must be supplied
locally. Included README explains browser, size and recording limits.

## Quick start and web hosting

Standalone visitors get a short non-modal first-visit guide for local music,
scratch moves and MIDI Learn. Dismiss guide remembers that choice in this
browser; Quick start reopens it anytime. It never starts audio or requests
hardware access. Fabric users can open it on demand without an automatic prompt.

`python3 tools/package_mercury_mix.py --web-only` produces
`artifacts/releases/Mercury-Mix-Web.zip`. Upload the contents of its Mercury Mix
folder to an HTTPS web directory, keeping assets beside index.html. Visitors
need only a browser; the web package contains no Python or desktop launchers.

## Records and complete projects

**Record crate → This project's records** retains imported local music for either
deck, with preview and a cached copy in this browser. You can load the same
record on A and B. A project crate holds up to 64 records / 512 MB; browser quota can be
smaller. A storage failure is reported as session-only availability. Remove
cached copy removes the browser copy, keeping the original file and small record
annotations. Each recording is identified by a SHA-256 fingerprint, so changing
its filename does not shuffle its marks; different audio gets a different identity.

**Record markings**, beneath the four scratch marks, adds notes and two actions:
Save marks to record deliberately saves those four positions, sound lengths and
notes as the record's defaults. Reset to saved marks restores them on the selected
deck. Loading the record starts from these defaults. Moving marks during a session
changes that project's deck, not other projects or record defaults. Existing
browser record defaults are preserved when importing another complete project;
previously unknown defaults can travel with the project. Defaults are local to
this browser/site, rather than automatically synchronized between Fabric nodes.

**Project → Save complete project** exports a `.mixproj` with:

- The project crate and both decks' cues, scratch lengths, notes, loops, tempo,
  effects, selected deck, crossfader and master level.
- All eight captured samples and their trims, custom Scratch Lab moves, all saved
  MIDI profiles, controller labels, hold behavior and velocity sensitivity.
- Shared effects settings, drum patterns/copied drum samples and recorded Tape.

Include source music is on by default for portability. It copies local records
and the source audio of loaded Fabric decks into the file. Without it,
source files must be cached, available on the Fabric, or reselected. New local
references match file content; legacy sets can match the selected original name.
Pending cues and settings are applied after matching, rather than discarded.
Complete projects are limited to 512 MB. File checksums and component validation
run before replacing the workspace. Opening saves a previous-project recovery
copy, or downloads that copy if browser recovery storage fails. Recover previous
project restores the earlier workspace. Music that was already missing can remain
a reference in a recovery copy. Project import does not enable MIDI or microphone
access, switch physical output devices, or start playback.

Legacy Save set / Open set remains a small reference/control file. Tape's own
Save project remains its four-track `.mercury` format. Complete projects are the
portable format for the whole instrument. Keep downloaded copies for durable
backup; browser storage is not a substitute for those files.

## Shared effects and MIDI diagnosis

Shared effects has a filtered delay and reverb, post-fader sends for A/B, sample
pads, drums and each Tape lane, bounded delay feedback, return level and bypass.
Returns feed Main and never their own sends. Choose Effects return as a Tape
recording source to print the wet sound to an armed track; its input monitoring
is off. Existing per-deck filter/echo and Tape Space controls remain available.

MIDI shows incoming note/CC, channel and value even for unmapped pads. Learning
adds a trigger; reassignment of an existing trigger is reported. Export MIDI setup / Import MIDI setup
backs up mappings independently; Use saved profile deliberately applies a stored
profile to the selected controller. Controller banks/presets can emit different
notes/channels; changing those on the hardware does not rewrite the application's
mapping. Profiles are associated with the controller manufacturer/name. MIDI
still requires a browser with Web MIDI; these changes do not add native Safari
or ordinary iOS browser support.

## Offline scratch starter records

**Scratch starters** loads one of two bundled MP3 records onto deck A or B:
**Shouts** (Yo, Fresh, Yeah, Hit it) or **Phrases** (Check it out, Break it down,
Bring the beat in, Here we go). Each has four prepared marks, sound lengths,
release modes, pace and human feel settings. They load stopped and work offline
in Fabric and standalone builds. Choose a mark, then tap a scratch move.

Change marks as usual, save record defaults explicitly, or retain your edits in
a set or complete project. Existing defaults take precedence over the prepared
marks. The picker also offers direct MP3 downloads and credits. These are
[Producer Space](https://producerspace.com/) vocal recordings under
[CC0](https://producerspace.com/license), trimmed, normalized and arranged into
four three-second slots per file. Full source URLs and hashes are in
`docs/mercury-scratch-sources.json`; the installation includes the credits file.
