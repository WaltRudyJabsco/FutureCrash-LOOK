"""Follow LOOK's media state on an existing AstroToo Fabric Signal face."""
import ipaddress
import json
import subprocess
import sys
import time
from pathlib import Path

import astro

LK = Path.home() / ".local/bin/lk"
EQ_ID = "fabric_eq"
EQ = dict(item_id=EQ_ID, disp=50, x=10, y=111, w=430, h=54, size=0, alig=4,
          sep=0, font=28, image_id=0, image_addr="", angle=0, hier=2, transp=100,
          animation=0, color_1="#36bdcc", color_2="#101820")


def main():
    cfg = json.loads(astro.SETTINGS.read_text())
    host = ipaddress.IPv4Address(cfg["host"])
    url = f"http://{host}:9000/divoom_api"
    def device(command, **fields):
        value = astro.fetch(url,dict(Command=command,**fields))
        if value.get("ReturnCode") != 0:
            raise ValueError(value.get("ReturnMessage") or command)
        return value

    caps = device("Device/GetLanCapabilities")
    if (caps.get("Hardware"),caps.get("LanApiVersion"),caps.get("LocalOnly")) != (530,1,True):
        raise ValueError("Expected local AstroToo LAN API v1")
    previous = None
    hidden = False
    last_write = float("-inf")
    while True:
        try:
            locked = astro.curtain()
        except (OSError, ValueError):
            locked = True
        if locked:
            if not hidden:
                device("Channel/OnOffScreen",OnOff=0)
                hidden = True
            previous = None
            time.sleep(1)
            continue
        client = astro.local_client(cfg["cookie"])
        media = astro.fetch("http://localhost:7331/api/media",client=client)
        active = media.get("active") is True
        entry = media.get("entry") or {}
        if active:
            key = ("player",media.get("state"),entry.get("id"),entry.get("title"),entry.get("artist"))
        else:
            status = astro.fetch("http://localhost:7331/api/status",client=client)
            key = ("signal",status.get("mode"),status.get("lo"),status.get("ok"))
        if key != previous and time.monotonic()-last_write >= 8:
            args = ["display","player"] if active else ["signal"]
            subprocess.run([str(LK),"astro",*args],check=True,timeout=75)
            last_write = time.monotonic()
            face = device("Device/GetLocalClockInfo",ClockId=60000)
            if face.get("NameEn") != "Fabric Signal" or not face.get("ItemList"):
                raise ValueError("Expected the existing Fabric Signal face")
            rows = face["ItemList"]
            present = any(row.get("item_id")==EQ_ID for row in rows)
            if active != present and not astro.curtain():
                rows = [row for row in rows if row.get("item_id")!=EQ_ID]
                if active:
                    rows.append(EQ)
                device("Device/PatchLocalClockInfo",ClockId=60000,ItemList=rows,
                       ItemIdList=[row["item_id"] for row in rows])
                saved = device("Device/GetLocalClockInfo",ClockId=60000)
                if any(row.get("item_id")==EQ_ID and row.get("disp")==50 for row in saved["ItemList"]) != active:
                    raise ValueError("Native EQ configuration did not verify")
                device("Channel/SetClockSelectId",ClockId=60000)
            if astro.curtain():
                device("Channel/OnOffScreen",OnOff=0)
                hidden = True
                previous = None
            else:
                if hidden:
                    device("Channel/OnOffScreen",OnOff=1)
                hidden = False
                previous = key
                print("Displayed",key[0],media.get("state"),flush=True)
        time.sleep(1)


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, ValueError, subprocess.SubprocessError) as exc:
        sys.exit(f"Astro display: {exc}")
