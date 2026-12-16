"""AstroToo USB audio, Fabric transport and LAN display for LOOK."""
import argparse
import http.cookiejar
import ipaddress
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

SETTINGS = Path.home() / ".local/share/look/astro-config.json"
SLOT = 60000


def fetch(url, payload=None, client=None):
    req = urllib.request.Request(url, data=None if payload is None else json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with (client or urllib.request.build_opener()).open(req, timeout=10) as response:
            result = json.load(response)
    except urllib.error.HTTPError as exc:
        with exc:
            body = exc.read(8192)
        try:
            detail = json.loads(body).get("error") or exc.reason
        except (ValueError, AttributeError):
            detail = exc.reason
        raise ValueError(f"HTTP {exc.code}: {detail}") from exc
    if result.get("error"):
        raise ValueError(result["error"])
    return result


def local_client(cookie):
    jar = http.cookiejar.MozillaCookieJar(cookie)
    jar.load(ignore_discard=True)
    for item in list(jar):
        if item.domain == "localhost" and not item.domain_specified:
            jar.clear(item.domain, item.path, item.name)
            item.domain = "localhost.local"
            jar.set_cookie(item)
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(jar))


def curtain():
    state = fetch("http://127.0.0.1:7332/v1/curtain")
    if state.get("ok") is not True or type(state.get("locked")) is not bool:
        raise ValueError("Curtain state unavailable")
    return state["locked"]


def sink():
    rows = json.loads(subprocess.check_output(["pactl", "-f", "json", "list", "sinks"]))
    matches = [row["name"] for row in rows if row["properties"].get("device.vendor.id", "").lower().endswith("3654")
               and row["properties"].get("device.product.id", "").lower().endswith("4b55")]
    if len(matches) != 1:
        raise ValueError("Connect one AstroToo USB audio device")
    return matches[0]


ROUTE = SETTINGS.with_name("astro-audio-output")


def selected_sink():
    try:
        value = ROUTE.read_text().strip()
    except OSError:
        return None
    return value if value.startswith("alsa_output.usb-") else None


def route_player():
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(3)
        sock.connect(str(Path.home() / ".local/share/look/media.sock"))
        request = {"command": ["set_property", "audio-device", "pulse/" + sink()], "request_id": 530}
        sock.sendall(json.dumps(request).encode() + b"\n")
        with sock.makefile("rb") as stream:
            for line in stream:
                reply = json.loads(line)
                if reply.get("request_id") == 530:
                    if reply.get("error") != "success":
                        raise ValueError(reply.get("error"))
                    return
    raise ValueError("Player disconnected before acknowledging audio route")


def main(argv):
    p = argparse.ArgumentParser(prog="lk astro")
    p.add_argument("command", choices=("discover","status","audio","media","monitor","display","signal","keys"))
    p.add_argument("action", nargs="?")
    p.add_argument("--host")
    p.add_argument("--cookie")
    args = p.parse_args(argv)
    config = json.loads(SETTINGS.read_text()) if SETTINGS.exists() else {}
    if args.command == "discover":
        devices = fetch("https://app.divoom-gz.com/Device/ReturnSameLANDevice")
        print(json.dumps([row.get("DevicePrivateIP") for row in devices.get("DeviceList",[]) if row.get("Hardware")==530]))
        return
    if args.command == "audio":
        if args.action == "default":
            ROUTE.unlink(missing_ok=True)
            print("Future LOOK queues use the default audio output")
        elif args.action == "route":
            route_player()
        elif args.action == "test":
            subprocess.run(["paplay","--device",sink(),"--volume=18000","/usr/share/sounds/freedesktop/stereo/complete.oga"],check=True)
        elif args.action is None:
            print(sink())
        else:
            p.error("audio accepts route or test")
        return
    host = str(ipaddress.IPv4Address(args.host or config.get("host","")))
    base = f"http://{host}:9000"
    def device(command, **fields):
        value = fetch(base+"/divoom_api", dict(Command=command, **fields))
        if value.get("ReturnCode") != 0:
            raise ValueError(value.get("ReturnMessage","Device request failed"))
        return value
    caps = device("Device/GetLanCapabilities")
    if (caps.get("Hardware"), caps.get("LocalOnly"), caps.get("LanApiVersion")) != (530,True,1):
        raise ValueError("Expected a local-only AstroToo v1")
    if args.command == "status":
        print(json.dumps(dict(firmware=caps["FirmwareVersion"],locked=curtain(),brightness=device("Sys/GetBrightness")["Brightness"]),indent=2))
        return
    if args.command == "monitor":
        previous = None
        while True:
            try:
                locked = curtain()
            except (OSError, ValueError):
                locked = True
            if locked != previous:
                if locked or previous is True:
                    device("Channel/OnOffScreen",OnOff=int(not locked))
                print("Curtain covered" if locked else "Curtain open",flush=True)
                previous = locked
            time.sleep(1)
    if curtain():
        raise ValueError("LOOK curtain is covered")
    client = local_client(args.cookie or config["cookie"])
    def media(action=None):
        if action is None:
            return fetch("http://localhost:7331/api/media",client=client)
        if action not in ("play","pause","toggle","stop","next","prev"):
            p.error("media accepts play, pause, toggle, stop, next or prev")
        return fetch("http://localhost:7331/api/media/control",{"action":action},client)
    if args.command == "media":
        if args.action == "play":
            name = sink()
            temporary = ROUTE.with_name("astro-route-" + uuid.uuid4().hex)
            temporary.write_text(name)
            temporary.replace(ROUTE)
            if media().get("active"):
                route_player()
        info = media(args.action)
        print(json.dumps({k:info[k] for k in ("state","active","entry","count","ok") if k in info},ensure_ascii=False))
        return
    if args.command == "keys":
        import struct
        inputs = list(Path("/sys/bus/hid/devices").glob("*:3654:4B55.*/input/input*/event*"))
        if len(inputs)!=1:
            raise ValueError("Connect one AstroToo HID device")
        event = struct.Struct("@llHHi")
        actions = {164:"toggle",163:"next",165:"prev",166:"stop",207:"play",119:"pause"}
        with open("/dev/input/"+inputs[0].name,"rb",buffering=0) as stream:
            while True:
                _,_,kind,key,value = event.unpack(stream.read(event.size))
                if kind==1 and value==1 and key in actions and not curtain():
                    media(actions[key])
    from astro_render import upload
    if args.command == "signal":
        status = fetch("http://localhost:7331/api/status",client=client)
        mode = "signal"
        label = "LO online" if status.get("lo") else "Backend online" if status.get("ok") else "Backend offline"
    else:
        mode = args.action or "player"
        if mode not in ("player","saver","curtain"):
            p.error("display accepts player, saver or curtain")
        label = media() if mode=="player" else None
    face = device("Device/GetLocalClockInfo",ClockId=SLOT)
    if face.get("NameEn") != "Fabric Signal":
        raise ValueError("Fabric Signal dial is required")
    renderer = Path(__file__).with_name("astro_render.py")
    python = sys.executable
    import importlib.util
    if importlib.util.find_spec("PIL") is None and Path("/usr/bin/python3").exists():
        python = "/usr/bin/python3"
    picture = subprocess.check_output([python,str(renderer),mode],input=json.dumps(label).encode())
    if curtain():
        raise ValueError("LOOK curtain is covered")
    upload(base,picture)
    device("Channel/SetClockSelectId",ClockId=SLOT)
    print("Displayed",mode)


def run(argv):
    try:
        return main(argv) or 0
    except (OSError,ValueError,KeyError,ImportError,subprocess.SubprocessError) as exc:
        print(f"LOOK Astro · {exc}",file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 0
