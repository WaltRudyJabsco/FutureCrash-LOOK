#!/bin/sh
set -eu
src=$(dirname "$(realpath "$0")")
envdir="$HOME/.local/share/look/astro-voice-env"
if [ ! -x "$envdir/bin/python" ]; then
    if command -v uv >/dev/null; then
        uv venv --python 3.12 --seed "$envdir"
    else
        /usr/bin/python3 -m venv "$envdir"
    fi
fi
if ! "$envdir/bin/python" -c 'import faster_whisper' 2>/dev/null; then
    "$envdir/bin/python" -m pip install 'faster-whisper>=1.1,<2'
fi
exec "$envdir/bin/python" "$src/astro_voice.py"
