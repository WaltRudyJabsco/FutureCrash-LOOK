#!/usr/bin/env python3
"""Build the same Mercury instrument as a portable static site, without Fabric data."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'signal-window'
PACKAGE = ROOT / 'standalone/mercury-mix'


def files(web_only=False):
    html = (ASSETS / 'mercury-mix.html').read_text()
    names = set(re.findall(r'/mix/assets/([\w.-]+)', html))
    names.update({'mercury-mix-worklet.js', 'mercury-studio-worklet.js'})
    payload = {'assets/' + name: (ASSETS / name).read_bytes() for name in sorted(names)}
    html = html.replace('/mix/assets/', './assets/')
    html = html.replace('<title>Mercury Mix · Fabric</title>', '<title>Mercury Mix</title>')
    html = html.replace('<meta charset="utf-8" />', '<meta charset="utf-8" />\n<meta name="mercury-standalone" content="true" />')
    html = html.replace('href="/mix"', 'href="./"')
    html = html.replace('<a href="/" class="back">Back to Fabric</a>', '<a href="./README.txt" class="back" target="_blank" rel="noopener">Getting started</a>')
    html = html.replace('THE FABRIC IS YOUR CRATE.', 'YOUR MUSIC. YOUR HANDS.')
    html = html.replace('DIG THROUGH THE FABRIC', 'BRING YOUR OWN RECORDS')
    html = html.replace('<div class="crate-view-tools">', '<div class="crate-view-tools" hidden>')
    html = html.replace('<div class="crate-search">', '<div class="crate-search" hidden>')
    html = html.replace('<button id="refresh">', '<button id="refresh" hidden>')
    payload['index.html'] = html.encode()
    if web_only:
        payload['README.txt'] = (PACKAGE / 'WEB-README.txt').read_bytes()
    else:
        for name in ('serve.py', 'Start Mercury Mix.command', 'Start Mercury Mix.bat', 'README.txt'):
            payload[name] = (PACKAGE / name).read_bytes()
    try:
        commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    except (OSError, subprocess.CalledProcessError):
        commit = 'source-checkout'
    payload['build.json'] = json.dumps({'name': 'Mercury Mix Standalone', 'commit': commit,
        'files': {name: hashlib.sha256(raw).hexdigest() for name, raw in sorted(payload.items())}}, indent=2).encode()
    return payload


def build(destination, web_only=False):
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + '.tmp')
    try:
        with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            for name, raw in sorted(files(web_only=web_only).items()):
                info = zipfile.ZipInfo('Mercury Mix/' + name, (1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = (0o100755 if name.endswith('.command') else 0o100644) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, raw)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    return destination


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'artifacts/releases/Mercury-Mix-Standalone.zip')
    parser.add_argument('--web-only', action='store_true', help='Package only public website files; no Python or desktop launchers')
    args = parser.parse_args()
    if args.web_only and args.output == ROOT / 'artifacts/releases/Mercury-Mix-Standalone.zip':
        args.output = ROOT / 'artifacts/releases/Mercury-Mix-Web.zip'
    print(build(args.output, web_only=args.web_only))
