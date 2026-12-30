#!/bin/sh
set -eu
if [ "$(id -u)" = 0 ]; then
    echo "Run as your normal desktop user. The USB rule alone uses sudo." >&2
    exit 1
fi
src=$(dirname "$(realpath "$0")")
test -x "$HOME/.local/bin/lk"
systemctl --user show-environment >/dev/null
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
printf '%s\n' 'SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ATTRS{idVendor}=="3654", ATTRS{idProduct}=="4b55", TAG+="uaccess"' > "$work/70-look-astro-hid.rules"
sudo install -m 0644 "$work/70-look-astro-hid.rules" /etc/udev/rules.d/
sudo udevadm control --reload-rules
for node in /sys/class/hidraw/hidraw*; do
    case "$(readlink -f "$node/device")" in
        *0003:3654:4B55.*) sudo udevadm trigger --action=add "$(readlink -f "$node")" ;;
    esac
done
sudo udevadm settle
install -Dm644 "$src/astro_remote.py" "$HOME/.local/share/look/astro_remote.py"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/look-astro-remote.service" <<'UNIT'
[Unit]
Description=LOOK AstroToo USB media controls

[Service]
ExecStart=/usr/bin/python3 "%h/.local/share/look/astro_remote.py"
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable look-astro-remote.service
systemctl --user restart look-astro-remote.service
systemctl --user is-active look-astro-remote.service
journalctl --user -u look-astro-remote.service -n 5 --no-pager
