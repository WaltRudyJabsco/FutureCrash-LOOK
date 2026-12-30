"""Capture only Jieli 3654:4b55 HID reports on Linux. Ctrl-C stops."""
import os
from pathlib import Path
import select
import sys
import time

USAGES = {0xe9:"volume up",0xea:"volume down",0xe2:"mute",0xcd:"play/pause",
          0xb5:"next track",0xb6:"previous track",0xb3:"fast forward",0xb7:"stop",
          0xb0:"play",0xb1:"pause"}
# This device advertised one unnumbered report with sixteen one-bit usages.
DESCRIPTOR = bytes.fromhex("050c0901a1011500250109e909ea09e209cd09b509b609b309b709ca09cb09cc09e00a50010a510109b009b1750195108142c0")
ORDER = (0xe9,0xea,0xe2,0xcd,0xb5,0xb6,0xb3,0xb7,0xca,0xcb,0xcc,0xe0,0x150,0x151,0xb0,0xb1)

def main():
    matches = []
    for path in Path("/sys/class/hidraw").glob("hidraw*"):
        dev = (path / "device").resolve()
        if dev.name.upper().startswith("0003:3654:4B55."):
            matches.append((Path("/dev") / path.name, dev))
    if len(matches) != 1:
        sys.exit(f"Found {len(matches)} matching USB HID interfaces. Connect one AstroToo by USB.")
    node, dev = matches[0]
    known = (dev/"report_descriptor").read_bytes() == DESCRIPTOR
    with node.open("rb",buffering=0) as stream:
        print(f"Listening on {node}. Decoder matches descriptor: {known}. Ctrl-C stops.",flush=True)
        while True:
            ready, _, _ = select.select([stream],[],[],10)
            if not ready:
                print("Listening · no USB report in the last 10 seconds",flush=True)
                continue
            data = os.read(stream.fileno(),64)
            if not data:
                sys.exit("USB device disconnected")
            labels = []
            if known and len(data)==2:
                mask = int.from_bytes(data,"little")
                labels = [USAGES.get(code,f"usage 0x{code:x}") for i,code in enumerate(ORDER) if mask & (1<<i)]
                if not mask:
                    labels = ["released"]
            print(time.strftime("%H:%M:%S"), data.hex(" "), ", ".join(labels),flush=True)
if __name__ == "__main__":
    try:
        main()
    except PermissionError as exc:
        sys.exit(f"Permission denied opening {exc.filename}. Run this same recorder with sudo on the workstation.")
    except OSError as exc:
        sys.exit(str(exc))
    except KeyboardInterrupt:
        pass
