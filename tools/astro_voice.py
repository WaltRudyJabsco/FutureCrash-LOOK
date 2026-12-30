"""One spoken turn through the AstroToo and the authorized Signal Window."""
import json
import os
from pathlib import Path
import select
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager, nullcontext

LOOK = Path.home()/".local/share/look"
sys.path.insert(0, str(LOOK))
import astro
from astro_remote import DESCRIPTOR
from faster_whisper import WhisperModel


def hid():
    devices = [p for p in Path("/sys/class/hidraw").glob("hidraw*")
               if (p/"device").resolve().name.upper().startswith("0003:3654:4B55.")]
    if len(devices) != 1 or (devices[0]/"device/report_descriptor").read_bytes()!=DESCRIPTOR:
        raise ValueError("Connect one AstroToo with the verified USB media interface")
    return (Path("/dev")/devices[0].name).open("rb", buffering=0)


def mic():
    sources = json.loads(subprocess.check_output(["pactl","-f","json","list","sources"]))
    matches = [s["name"] for s in sources if not s["name"].endswith(".monitor")
               and s["properties"].get("device.vendor.id","").lower().endswith("3654")
               and s["properties"].get("device.product.id","").lower().endswith("4b55")]
    if len(matches)!=1:
        raise ValueError("AstroToo USB microphone unavailable")
    return matches[0]


def unlocked():
    if astro.curtain():
        raise ValueError("LOOK curtain is covered")


def press(stream, seconds, mask=8):
    end = time.monotonic()+seconds
    while time.monotonic()<end:
        unlocked()
        if select.select([stream],[],[],min(0.5,max(0,end-time.monotonic())))[0]:
            data = stream.read(2)
            if len(data)!=2:
                raise OSError("AstroToo disconnected")
            if int.from_bytes(data,"little")==mask:
                return True
    return False


@contextmanager
def voice_controls():
    ctl = ["systemctl","--user"]
    unit = "look-astro-remote.service"
    running = subprocess.run(ctl+["is-active","--quiet",unit]).returncode==0
    if running:
        subprocess.run(ctl+["stop",unit],check=True)
    try:
        yield
    finally:
        if running:
            subprocess.run(ctl+["start",unit],check=True)


def main(model=None, back=None):
    source, sink = mic(), astro.sink()
    speech = shutil.which("espeak-ng") or shutil.which("espeak")
    if not speech:
        raise ValueError("Install espeak-ng to enable spoken replies")
    client = astro.local_client(json.loads(astro.SETTINGS.read_text())["cookie"])
    status = astro.fetch("http://localhost:7331/api/status",client=client)
    if not status.get("lo") or status.get("mode")!="lo":
        raise ValueError("Albert LO must be online in Signal Window")
    unlocked()
    print("Preparing local English speech recognition (first use downloads base.en)…",flush=True)
    model = model or WhisperModel("base.en",device="cpu",compute_type="int8")
    with tempfile.TemporaryDirectory() as temp:
        recording = Path(temp)/"question.wav"
        with (voice_controls() if back is None else nullcontext()), hid() as stream:
            print("Tap PLAY/PAUSE to speak (waiting 60 seconds).",flush=True)
            if back is None and not press(stream,60):
                return
            if back is not None:
                subprocess.run(["paplay","--device",sink,"--volume=20000","/usr/share/sounds/freedesktop/stereo/message.oga"],check=True)
            proc = subprocess.Popen(["parecord","--device",source,"--rate=16000","--channels=1",
                                     "--format=s16le","--file-format=wav",str(recording)])
            try:
                print("Listening. Tap PLAY/PAUSE again to finish, or speak for up to 20 seconds.",flush=True)
                press(stream,20,back or 8)
            finally:
                if proc.poll() is None:
                    proc.send_signal(signal.SIGINT)
                proc.wait(timeout=5)
        unlocked()
        segments,_ = model.transcribe(str(recording),language="en",vad_filter=True)
        question = " ".join(s.text.strip() for s in segments).strip()
        if not question:
            raise ValueError("No speech detected from the AstroToo mic")
        if back is None:
            print("Heard:",question,flush=True)
        unlocked()
        payload = dict(text=question,session="astro-voice",visual=False,files=[])
        req = urllib.request.Request("http://localhost:7331/api/chat",json.dumps(payload).encode(),
                                     {"Content-Type":"application/json"})
        with client.open(req,timeout=180) as response:
            answer=json.load(response)
        if answer.get("error") or not answer.get("text"):
            raise ValueError(answer.get("error") or "Signal Window returned no reply")
        unlocked()
        if back is None:
            print("Albert:",answer["text"],flush=True)
        wav = Path(temp)/"reply.wav"
        subprocess.run([speech,"--stdin","-w",str(wav)],input=answer["text"],text=True,check=True)
        unlocked()
        subprocess.run(["paplay","--device",sink,str(wav)],check=True)


if __name__=="__main__":
    try:
        if "--back-service" in sys.argv:
            back=json.loads((Path.home()/".config/look/astro-voice-button.json").read_text())["mask"]
            if back < 64 or back > 32768 or back & (back-1):
                raise ValueError("Invalid Back calibration")
            model=WhisperModel("base.en",device="cpu",compute_type="int8")
            while True:
                with hid() as stream:
                    while True:
                        data=stream.read(2)
                        if len(data)!=2:
                            raise OSError("AstroToo disconnected")
                        if int.from_bytes(data,"little")==back:
                            break
                main(model,back)
        else:
            main()
    except (OSError,ValueError,KeyError,subprocess.SubprocessError) as exc:
        sys.exit(f"Astro voice: {exc}")
