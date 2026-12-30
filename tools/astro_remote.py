"""Forward verified AstroToo USB controls to the current user's LOOK player."""
import json
import subprocess
import sys
import time
from pathlib import Path

LK = Path.home() / ".local/bin/lk"
DESCRIPTOR = bytes.fromhex("050c0901a1011500250109e909ea09e209cd09b509b609b309b709ca09cb09cc09e00a50010a510109b009b1750195108142c0")


def command(*args):
    result = subprocess.run([str(LK), "astro", "media", *args], check=True,
                            stdout=subprocess.PIPE, text=True, timeout=30)
    return json.loads(result.stdout)


def listen():
    matches = [p for p in Path("/sys/class/hidraw").glob("hidraw*")
               if (p/"device").resolve().name.upper().startswith("0003:3654:4B55.")]
    if len(matches) != 1:
        raise OSError("Waiting for one AstroToo")
    device = matches[0]
    if (device/"device/report_descriptor").read_bytes() != DESCRIPTOR:
        raise OSError("Unexpected AstroToo report layout")
    with (Path("/dev")/device.name).open("rb", buffering=0) as stream:
        print("Listening on", device.name, flush=True)
        previous = 0
        while True:
            data = stream.read(2)
            if len(data) != 2:
                raise OSError("AstroToo disconnected")
            mask = int.from_bytes(data,"little")
            pressed = mask & ~previous
            previous = mask
            if pressed not in (8,16,32):
                continue
            try:
                action = "prev" if pressed == 32 else "next"
                if pressed == 8:
                    state = command()
                    action = "pause" if state["state"] == "playing" else "play"
                result = command(action)
                print(action, result.get("state"), flush=True)
            except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
                print("LOOK control failed:", exc, file=sys.stderr, flush=True)


if __name__ == "__main__":
    last_error = None
    while True:
        try:
            listen()
        except OSError as exc:
            if str(exc) != last_error:
                print(exc, file=sys.stderr, flush=True)
            last_error = str(exc)
            time.sleep(3)
