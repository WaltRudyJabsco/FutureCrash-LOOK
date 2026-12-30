"""Learn a dedicated USB voice button from two matching taps."""
import json
import select
import sys
import time
from pathlib import Path
from astro_remote import DESCRIPTOR


def learn():
    devices = [p for p in Path("/sys/class/hidraw").glob("hidraw*")
               if (p/"device").resolve().name.upper().startswith("0003:3654:4B55.")]
    if len(devices)!=1 or (devices[0]/"device/report_descriptor").read_bytes()!=DESCRIPTOR:
        raise ValueError("Connect one supported AstroToo by USB.")
    with (Path("/dev")/devices[0].name).open("rb",buffering=0) as stream:
        button = None
        for i in (1,2):
            print(f"Tap and release BACK only ({i}/2). Waiting 12 seconds…",flush=True)
            end=time.monotonic()+12
            down=0
            while time.monotonic()<end:
                if not select.select([stream],[],[],max(0,end-time.monotonic()))[0]:
                    break
                raw=stream.read(2)
                if len(raw)!=2:
                    raise ValueError("USB device disconnected.")
                mask=int.from_bytes(raw,"little")
                print("USB",raw.hex(" "),flush=True)
                if mask:
                    if mask & (mask-1) or mask in (1,2,4,8,16,32):
                        raise ValueError("Back shares a media/volume control or produces a chord. No new binding saved.")
                    if down and down!=mask:
                        raise ValueError("Ambiguous report sequence. No new binding saved.")
                    down=mask
                elif down:
                    if button is not None and button!=down:
                        raise ValueError("The two taps differed. No new binding saved.")
                    button=down
                    break
            else:
                raise ValueError("Timed out waiting for Back.")
            if not down or mask!=0:
                raise ValueError("No complete Back report and release in this device mode. No new binding saved.")
        path=Path.home()/".config/look/astro-voice-button.json"
        path.parent.mkdir(parents=True,exist_ok=True)
        temp=path.with_suffix(".tmp")
        temp.write_text(json.dumps({"mask":button}))
        temp.replace(path)
        print("Learned Back:",button.to_bytes(2,"little").hex(" "))


if __name__=="__main__":
    try:
        learn()
    except (OSError,ValueError) as exc:
        sys.exit(str(exc))
