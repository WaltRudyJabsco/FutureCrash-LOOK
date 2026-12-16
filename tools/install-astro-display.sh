#!/bin/sh
set -eu
src=$(dirname "$(realpath "$0")")
dest="$HOME/.local/share/look"
test -r "$dest/astro-config.json"
test -r "$dest/astro.py"
install -m 644 "$src/astro_display.py" "$dest/astro_display.py"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/look-astro-display.service" <<'UNIT'
[Unit]
Description=LOOK AstroToo player display
StartLimitIntervalSec=300
StartLimitBurst=3

[Service]
ExecStart=/usr/bin/python3 "%h/.local/share/look/astro_display.py"
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable look-astro-display.service
systemctl --user restart look-astro-display.service
systemctl --user is-active look-astro-display.service
