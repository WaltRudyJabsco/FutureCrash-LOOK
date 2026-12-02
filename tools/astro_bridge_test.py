"""Run on the LOOK playback node to test desktop delivery of AstroToo controls."""
import json
import os
import select
from pathlib import Path
import socket
import subprocess
import time

def mpv(*args):
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(3)
        sock.connect(str(Path.home()/".local/share/look/media.sock"))
        sock.sendall(json.dumps({"command":args,"request_id":530}).encode()+b"\n")
        with sock.makefile("rb") as stream:
            for line in stream:
                reply=json.loads(line)
                if reply.get("request_id")==530:
                    if reply["error"]!="success":
                        raise RuntimeError(reply["error"])
                    return reply.get("data")
    raise RuntimeError("Player disconnected")

def prop(name):
    return mpv("get_property",name)


def bridge_press(stream, expected, action):
    previous = 0
    print(f"Press {action.upper()} once on the AstroToo now.", flush=True)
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
            if prop("idle-active"):
                raise RuntimeError("LK Player is idle")
            subprocess.run(["lk","astro","media",action],check=True)
            time.sleep(0.5)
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

def main():
    subprocess.run(["lk","astro","media","play"],check=True)
    original=prop("playlist")
    index=prop("playlist-pos")
    original_id=original[index]["id"]
    path=original[index]["filename"]
    added=[]
    usb=reader()
    try:
        # Two temporary copies distinguish one next event from two. Do not edit the saved queue.
        for _ in range(2):
            before={row["id"] for row in prop("playlist")}
            mpv("loadfile",path,"append")
            new=[row["id"] for row in prop("playlist") if row["id"] not in before]
            if len(new)!=1:
                raise RuntimeError("Playlist changed during setup")
            added.extend(new)
        bridge_press(usb.stdout, 1 << 4, "next")
        delta=prop("playlist-pos")-index
        print(f"Right moved {delta} playlist positions (expected 1).",flush=True)
        prior=prop("pause")
        bridge_press(usb.stdout, 1 << 3, "toggle")
        after=prop("pause")
        print(f"LK Player pause state: {prior} -> {after}. "+("Toggle reached LK Player." if prior!=after else "No toggle observed."),flush=True)
    finally:
        usb.stdout.close()
        usb.terminate()
        rows=prop("playlist")
        current=prop("playlist-pos")
        if 0<=current<len(rows) and rows[current]["id"] in added:
            for pos,row in enumerate(rows):
                if row["id"]==original_id:
                    mpv("set_property","playlist-pos",pos)
                    break
        for pos,row in reversed(list(enumerate(prop("playlist")))):
            if row["id"] in added:
                mpv("playlist-remove",pos)

if __name__=="__main__":
    try:
        main()
    except (OSError,RuntimeError,subprocess.SubprocessError,KeyboardInterrupt,EOFError) as exc:
        raise SystemExit(f"Test ended: {exc}")
