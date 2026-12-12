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
