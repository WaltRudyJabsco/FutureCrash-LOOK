"""One private bookmark for Fabric Lounge; never enables public sharing."""
import argparse
import json
import subprocess
import sys
import urllib.parse
import webbrowser
from pathlib import Path


def private_url(host='signal', local=False):
    import mixer
    base=mixer.origin(host)
    if local:
        return base+'/lounge'
    try:
        core=Path.home()/'.local/share/future-crash-look/core'
        if str(core) not in sys.path:sys.path.insert(0,str(core))
        import tailscale_serve
        binary=tailscale_serve.tailscale_binary()
        if binary:
            result=subprocess.run([binary,'status','--json'],capture_output=True,text=True,timeout=6)
            data=json.loads(result.stdout) if result.returncode==0 else {}
            name=(data.get('Self') or {}).get('DNSName','').rstrip('.')
            if name.endswith('.ts.net') and urllib.parse.urlsplit('https://'+name).hostname==name:
                port=urllib.parse.urlsplit(base).port
                return 'https://'+name+':'+str(port)+'/lounge'
    except (OSError,ValueError,ImportError,subprocess.SubprocessError):pass
    return base+'/lounge'


def main(argv=None):
    parser=argparse.ArgumentParser(prog='lk lounge',description='Fabric Lounge: one private bookmark for Quest, Museum, Gypsy, Theater and voice Signal.')
    parser.add_argument('--host',choices=['signal','albert'],default='signal')
    parser.add_argument('--url',action='store_true',help='Print the private Lounge bookmark without opening it')
    parser.add_argument('--local',action='store_true',help='Use the local browser preview address')
    args=parser.parse_args(argv)
    try:
        url=private_url(args.host,args.local)
        if not args.url:webbrowser.open(url)
        print(url)
        if not args.url:print('Quest: connect to your private Fabric network, bookmark this HTTPS address, then approve its browser code with lk fabric allow CODE trust.')
        return 0
    except (OSError,ValueError) as exc:print('Fabric Lounge: '+str(exc));return 1
