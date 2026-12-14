MERCURY MIX
Two decks, scratch gestures, sample pads, four-track tape and drums.

START
Unzip the entire folder. Python 3.9 or newer is needed only for the local launcher;
there are no Python packages to install. Chrome is the recommended browser
for MIDI. Keyboard and pointer controls do not require a MIDI controller.

macOS: open Start Mercury Mix.command. If macOS blocks the downloaded
launcher, open Terminal in this folder and run: python3 serve.py
Windows: open Start Mercury Mix.bat (requires Python 3.9 or newer).
Linux: open a terminal in this folder and run: python3 serve.py
Open the printed address in Chrome if your default browser is different.
Keep the terminal open while playing. Ctrl-C stops the local server.
If the port is occupied: python3 serve.py --port 0

You can also host index.html and assets together on any HTTPS static website,
including inside a subfolder. No Fabric, account, API key or backend is needed.
Double-clicking index.html directly is not a supported launch method.

FIRST SOUNDS
Click Demo set to try two original synthesized demo tracks.
Record crate > Add audio files loads your own music onto the two decks.
You can also drop a file onto a deck. Local files stay on your device.
File limit: 48 MB; track limit: eight minutes. Codec support depends on browser.
Select a deck, mark a sound, then use scratch move buttons or keyboard keys.
MIDI > Enable MIDI > choose a controller > choose action > Learn > hit a pad.
Velocity sensitivity controls scratch travel/attack and sample/drum loudness.
Off gives fixed strength; Human variation remains a separate scratch setting.
Last hit shows the velocity sent by the hardware. A fixed-velocity controller
cannot supply different hit strengths. MIDI access requires browser permission.

TAPE AND DRUMS
Tape starts with Track 1 armed for Drums. Record armed captures the beat.
Stop, disarm Track 1, arm Track 2 and choose another source to overdub.
Tape holds up to 120 seconds per track, less at unusually high sample rates.
Drums has sixteen steps, four voices and four pattern banks. Voices can copy
samples from Mix pads. Microphone permission is requested only on Connect.

SAVING
Save set stores Mix controls and references; local music must be selected again.
Save project in Tape includes its actual audio and copied drum samples.
Samples, custom moves, MIDI mappings and recovery are saved in this browser.
They are not shared between devices or different website addresses. Keep
exported project files and recordings for durable copies and backups.
A Fabric set can be opened, but its remote tracks must be supplied locally.

No music library, credentials, personal settings, analytics, or external scripts
are included. The server listens only on this computer and accepts no uploads.
Source: https://github.com/WaltRudyJabsco/FutureCrash-LOOK

COMPLETE PROJECTS AND RECORD MEMORY
Project > Save complete project saves the crate, source music (optional), deck
cues, record notes, sample pads and trims, custom moves, MIDI profiles, shared
effects, drums and Tape audio together in a .mixproj file. Use Open complete
project to return to it, or Recover previous project to restore the replaced
workspace. Project files are limited to 512 MB. Keep downloaded copies for backup.

Imported records stay in the crate for either deck, cached in this browser.
Under Record markings, Save marks to record sets that recording's defaults;
Reset to saved marks restores them. Project edits do not change record defaults
until you explicitly save them. Site addresses and browsers have separate storage.

Shared effects provides delay/reverb sends from decks, pads, drums and Tape.
Record Effects return on Tape to print the wet sound. MIDI setup can be exported
and imported separately. Incoming channel/note feedback helps diagnose changed
controller banks. Neither importing a project nor a profile enables hardware access.

Each of the four scratch marks keeps its own sound length, release mode,
scratch pace and human feel. Adjusting these controls updates the selected mark.
Save marks to record keeps them as reusable defaults; complete projects and
saved sets preserve their own versions. Older marks keep the current controls.
