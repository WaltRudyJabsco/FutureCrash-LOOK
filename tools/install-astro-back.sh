#!/bin/sh
set -eu
src=$(dirname "$(realpath "$0")")
dest="$HOME/.local/share/look"
systemctl --user show-environment >/dev/null
/usr/bin/python3 "$src/astro_learn_back.py"
envdir="$dest/astro-voice-env"
if [ ! -x "$envdir/bin/python" ]; then
    if command -v uv >/dev/null; then uv venv --python 3.12 --seed "$envdir"; else /usr/bin/python3 -m venv "$envdir"; fi
fi
if ! "$envdir/bin/python" -c 'import faster_whisper' 2>/dev/null; then
    "$envdir/bin/python" -m pip install 'faster-whisper>=1.1,<2'
fi
"$envdir/bin/python" -c 'from faster_whisper import WhisperModel; WhisperModel("base.en",device="cpu",compute_type="int8")'
install -m 644 "$src/astro_voice.py" "$dest/astro_voice.py"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/look-astro-voice.service" <<'UNIT'
[Unit]
Description=Albert voice via AstroToo Back button

[Service]
ExecStart="%h/.local/share/look/astro-voice-env/bin/python" "%h/.local/share/look/astro_voice.py" --back-service
Environment=PATH=/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:/usr/bin:/bin
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable look-astro-voice.service
systemctl --user restart look-astro-voice.service
systemctl --user is-active look-astro-voice.service
