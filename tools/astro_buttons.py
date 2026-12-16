"""Read AstroToo USB input events until Ctrl-C. Requires Linux and Python 3."""
from datetime import datetime
from pathlib import Path
import struct
import sys

devices = list(Path('/sys/bus/hid/devices').glob('*:3654:4B55.*/input/input*/event*'))
if len(devices) != 1:
    sys.exit(f'Expected one AstroToo input interface, found {len(devices)}')
node = Path('/dev/input') / devices[0].name
event = struct.Struct('@llHHi')
keys = {113:'mute',114:'volume down',115:'volume up',163:'next track',
        164:'play/pause',165:'previous track',166:'stop',207:'play',119:'pause'}
try:
    with node.open('rb', buffering=0) as stream:
        print(f'Listening to AstroToo at {node}. Press Ctrl-C to finish.', flush=True)
        while True:
            raw = stream.read(event.size)
            if len(raw) != event.size:
                sys.exit('Device disconnected')
            sec, usec, kind, code, value = event.unpack(raw)
            if kind:
                stamp = datetime.fromtimestamp(sec).strftime('%H:%M:%S')
                name = keys.get(code,'') if kind == 1 else ''
                print(f'{stamp}.{usec//1000:03} type={kind} code={code} value={value} {name}',flush=True)
except KeyboardInterrupt:
    pass
except OSError as exc:
    sys.exit(str(exc))
