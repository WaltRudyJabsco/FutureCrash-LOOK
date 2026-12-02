"""Run on the LOOK playback node to test desktop delivery of AstroToo controls."""
import json
import os
import select
from pathlib import Path
import subprocess
import time

def bridge_press(stream, expected, action):
    previous = 0
    label = "the same play/pause gesture that produced 08 00" if action == "toggle" else "joystick RIGHT"
    print(f"Press {label} once now.", flush=True)
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        if not select.select([stream], [], [], max(0, deadline-time.monotonic()))[0]:
            break
        data = stream.read(2)
        if len(data) != 2:
            raise RuntimeError("USB reader stopped")
        mask = int.from_bytes(data, "little")
        print("USB", data.hex(" "), flush=True)
        pressed = mask & ~previous
        previous = mask
        if pressed & expected:
            # Only the device reader needs elevated permissions. LOOK runs as the user.
            if action == "toggle":
                current = status()
                action = "pause" if current.get("state") == "playing" else "play"
                print("Playback before press:",current.get("state"),flush=True)
            print("Forwarding", action, "to LOOK", flush=True)
            result = subprocess.run(["lk","astro","media",action],check=True,stdout=subprocess.PIPE,text=True)
            print(result.stdout.strip(), flush=True)
            return
    raise RuntimeError(f"No matching {action} report in 40 seconds")

def reader():
    candidates = [path for path in Path("/sys/class/hidraw").glob("hidraw*")
                  if (path/"device").resolve().name.upper().startswith("0003:3654:4B55.")]
    if len(candidates) != 1:
        raise RuntimeError("Connect one AstroToo USB device")
    path = candidates[0]
    descriptor = (path/"device/report_descriptor").read_bytes()
    if descriptor.hex() != "050c0901a1011500250109e909ea09e209cd09b509b609b309b709ca09cb09cc09e00a50010a510109b009b1750195108142c0":
        raise RuntimeError("USB report layout differs from the verified AstroToo descriptor")
    node = "/dev/"+path.name
    args = ["cat",node]
    if not os.access(node,os.R_OK):
        subprocess.run(["sudo","-v"],check=True)
        args = ["sudo","-n",*args]
    return subprocess.Popen(args,stdout=subprocess.PIPE,bufsize=0)

def status():
    output = subprocess.check_output(["lk","astro","media"],text=True)
    return json.loads(output)

def main():
    usb = reader()
    try:
        state = status()
        if state.get("state") == "stopped" and state.get("count",0) > 0:
            # Older LOOK builds can leave an empty mpv worker alive after EOF.
            subprocess.run(["lk","astro","media","stop"],check=True)
        subprocess.run(["lk","astro","media","play"],check=True)
        for _ in range(12):
            state = status()
            if state.get("active") and state.get("state") == "playing":
                break
            time.sleep(0.25)
        else:
            raise RuntimeError("Playback did not start; no button test was run. State: "+str(state.get("state")))
        for bit, action in [(3,"toggle"),(4,"next")]:
            before = status()
            bridge_press(usb.stdout,1 << bit,action)
            after = status()
            print(f"{action}: {before.get('state')} -> {after.get('state')}; "
                  f"queue size {after.get('count')}; "
                  f"track {(after.get('entry') or {}).get('title')}",flush=True)
            if action=="next" and after.get("count")==1:
                print("One saved queue entry; this run cannot verify a change to a different song.")
    finally:
        usb.stdout.close()
        if usb.poll() is None:
            usb.terminate()
        usb.wait(timeout=5)

if __name__=="__main__":
    try:
        main()
    except (OSError,RuntimeError,subprocess.SubprocessError,KeyboardInterrupt,EOFError) as exc:
        raise SystemExit(f"Test ended: {exc}")
