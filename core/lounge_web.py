"""Private Fabric Lounge: bounded discovery, local speech and Signal's existing chat.

The page is a public shell like Signal's home page. Every data/audio/chat request
still requires the host's normal lo.use endpoint authorization.
"""
from __future__ import annotations
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path

ASSETS = {
    'lounge.html': 'text/html; charset=utf-8',
    'lounge.css': 'text/css; charset=utf-8',
    'lounge.js': 'text/javascript; charset=utf-8',
    'lounge-room.js': 'text/javascript; charset=utf-8',
    'lounge-three.module.js': 'text/javascript; charset=utf-8',
    'lounge-three.core.js': 'text/javascript; charset=utf-8',
    'lounge-three.LICENSE': 'text/plain; charset=utf-8',
}
MAX_AUDIO_BYTES = 4 * 1024 * 1024
MAX_RECORD_SECONDS = 45
SPEECH_LOCK = threading.Lock()


def asset(name):
    if name not in ASSETS:
        raise ValueError('Unknown Lounge asset')
    roots = [Path(__file__).resolve().parent.parent / 'signal-window',
             Path.home() / '.local/share/signal-window', Path.home() / '.local/share/albert']
    for root in roots:
        path = root / name
        if path.is_file():
            return path.read_bytes()
    raise ValueError('Lounge files are missing; update this host')


def send(handler, status, value, content='application/json; charset=utf-8'):
    data = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode()
    handler.send_response(status)
    for key, text in [('Content-Type', content), ('Content-Length', str(len(data))),
                      ('Cache-Control', 'private, no-store'), ('X-Content-Type-Options', 'nosniff'),
                      ('Referrer-Policy', 'same-origin'),
                      ('Permissions-Policy', 'xr-spatial-tracking=(self), microphone=(self), camera=()'),
                      ('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'")]:
        handler.send_header(key, text)
    handler.end_headers()
    handler.wfile.write(data)


def owner(name):
    try:
        value = json.loads((Path.home() / '.config/look' / (name + '.json')).read_text()).get('node')
        return value if isinstance(value, str) and 0 < len(value) <= 100 else 'local'
    except (OSError, ValueError, AttributeError):
        return 'local'


def node_json(node_url, path, payload=None, timeout=15):
    request = urllib.request.Request(node_url + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.load(response)
    except urllib.error.HTTPError as exc:
        raise ValueError('Fabric service returned HTTP ' + str(exc.code)) from exc
    if not isinstance(data, dict) or data.get('error'):
        raise ValueError(str(data.get('error') if isinstance(data, dict) else 'Invalid Fabric response'))
    return data


def library(node_url, section, query=''):
    if section not in {'museum', 'gypsy', 'theater'} or len(query) > 160:
        raise ValueError('Choose Museum, Gypsy or Theater')
    target = owner({'museum': 'museum', 'gypsy': 'animations', 'theater': 'media_storage'}[section])
    suffix = '?' + urllib.parse.urlencode({'target': target})
    if section == 'museum':
        data = node_json(node_url, '/v1/museum' + suffix)
        rows = []
        for row in data.get('items', []):
            if not isinstance(row, dict) or row.get('removal_due') or not (row.get('downloaded') or row.get('available_offline')):
                continue
            if query and query.casefold() not in ' '.join(str(row.get(k) or '') for k in ('title', 'artist')).casefold():
                continue
            rows.append({**{k: row.get(k, '') for k in ('id', 'title', 'artist', 'date', 'medium', 'museum', 'favorite')},
                         'image': '/api/museum/image?' + urllib.parse.urlencode({'target': target, 'id': row['id']})})
        return {'items': rows[:3000], 'owner': target, 'offline': bool(data.get('offline')), 'total': len(rows)}
    if section == 'gypsy':
        data = node_json(node_url, '/v1/gypsy' + suffix)
        rows = [dict(id=row['id'], title=str(row.get('title') or 'Gypsy Astronaut'),
                     image='/api/gypsy/image?' + urllib.parse.urlencode({'id': row['id']}))
                for row in (data.get('items') or {}).values() if isinstance(row, dict) and row.get('sha256') and row.get('id')]
        return {'items': rows[:6000], 'owner': target, 'total': len(rows), 'state': data.get('state', 'ready')}
    data = node_json(node_url, '/v1/theater' + suffix, {'action': 'search', 'query': query, 'kind': 'video'}, timeout=45)
    rows = []
    for row in data.get('items', []):
        if not isinstance(row, dict) or not row.get('id'):
            continue
        if not str(row.get('media_type') or '').startswith('video'):
            continue
        rows.append({'id': row['id'], 'title': str(row.get('title') or 'Movie'),
                     'stream': '/api/media/browser?' + urllib.parse.urlencode({'node': target, 'id': row['id']})})
    return {'items': rows[:100], 'owner': target, 'total': len(rows)}


def speech_module():
    paths = [Path.home() / '.local/share/look/transcription.py', Path(__file__).resolve().parent.parent / 'look/transcription.py']
    source = next((p for p in paths if p.is_file()), None)
    if not source:
        raise ValueError('Local transcription is missing. Update LOOK and run lk transcribe setup.')
    if str(source.parent) not in sys.path:
        sys.path.insert(0, str(source.parent))
    spec = importlib.util.spec_from_file_location('lounge_transcription', source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.TRANSCRIBE_TIMEOUT = 150
    return module


def transcribe_audio(raw, content):
    extension = {'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/wav': '.wav'}.get(content.split(';')[0])
    if not extension or not 0 < len(raw) <= MAX_AUDIO_BYTES:
        raise ValueError('Record up to 45 seconds of microphone audio')
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        raise ValueError('Install ffmpeg on this Fabric host to use voice input')
    if not SPEECH_LOCK.acquire(blocking=False):
        raise ValueError('Another voice clip is being transcribed; try again when it finishes')
    try:
        with tempfile.TemporaryDirectory(prefix='fabric-lounge-voice-') as folder:
            source = Path(folder) / ('recording' + extension)
            source.write_bytes(raw)
            wav = Path(folder) / 'voice.wav'
            result = subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-i', str(source), '-t', str(MAX_RECORD_SECONDS),
                                     '-vn', '-ac', '1', '-ar', '16000', str(wav)], capture_output=True, timeout=25)
            if result.returncode or not wav.is_file():
                raise ValueError('Could not read this microphone recording; try another short clip')
            text = speech_module().transcribe(wav)
            if not text.strip():
                raise ValueError('No speech detected; nothing was sent to Signal')
            return {'text': text[:6000]}
    finally:
        SPEECH_LOCK.release()


def read_body(handler, limit):
    origin = urllib.parse.urlsplit(handler.headers.get('Origin', ''))
    if origin.netloc and origin.netloc != handler.headers.get('Host'):
        raise ValueError('Same-origin request required')
    size = int(handler.headers.get('Content-Length') or 0)
    if not 0 < size <= limit:
        raise ValueError('Request is empty or too large')
    return handler.rfile.read(size)


def chat(handler, data):
    text, session = data.get('text'), data.get('session')
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 8000:
        raise ValueError('Ask Signal a question up to 8000 characters')
    if not isinstance(session, str) or not session.startswith('lounge-') or len(session) > 100:
        raise ValueError('Invalid Lounge conversation')
    context = data.get('context', '')
    if not isinstance(context, str) or len(context) > 1200:
        raise ValueError('Lounge context is too long')
    payload = {'text': text, 'lounge_context': context,
               'session': session, 'visual': False, 'media_endpoint': 'browser', 'files': []}
    request = urllib.request.Request('http://127.0.0.1:7331/api/chat', data=json.dumps(payload).encode(),
        headers={'Content-Type': 'application/json', 'Cookie': handler.headers.get('Cookie', '')})
    try:
        with urllib.request.urlopen(request, timeout=210) as response:
            value = json.load(response)
    except urllib.error.HTTPError as exc:
        try:
            value = json.load(exc)
            detail = value.get('error')
        except (ValueError, AttributeError):
            detail = None
        raise ValueError(detail or 'Signal returned HTTP ' + str(exc.code)) from exc
    return value


def get(handler, node_url, history_reader=None):
    parsed = urllib.parse.urlsplit(handler.path)
    path = parsed.path
    if path in {'/lounge', '/lounge/'} or path.startswith('/lounge/assets/'):
        name = 'lounge.html' if path in {'/lounge', '/lounge/'} else path.removeprefix('/lounge/assets/')
        return send(handler, 200, asset(name), ASSETS[name])
    if path == '/api/lounge/history':
        session = (urllib.parse.parse_qs(parsed.query).get('session') or [''])[0]
        if not session.startswith('lounge-') or len(session) > 100:
            raise ValueError('Invalid Lounge conversation')
        if history_reader is not None:
            return send(handler, 200, {'rows': history_reader(session)[-30:]})
        request = urllib.request.Request('http://127.0.0.1:7331/api/lounge/history?' + urllib.parse.urlencode({'session': session}),
            headers={'Cookie': handler.headers.get('Cookie', '')})
        with urllib.request.urlopen(request, timeout=10) as response:
            return send(handler, 200, json.load(response))
    if path == '/api/lounge/config':
        return send(handler, 200, {'signal': '/', 'museum': '/museum', 'gypsy': '/gypsy', 'theater': '/theater',
            'bookmark': '/lounge', 'speech': 'Local transcription; microphone stays off until Talk is pressed',
            'max_record_seconds': MAX_RECORD_SECONDS})
    if path == '/api/lounge/library':
        params = urllib.parse.parse_qs(parsed.query)
        return send(handler, 200, library(node_url, (params.get('section') or ['museum'])[0], (params.get('q') or [''])[0]))
    raise ValueError('Unknown Lounge route')


def post(handler):
    path = urllib.parse.urlsplit(handler.path).path
    if path == '/api/lounge/transcribe':
        return send(handler, 200, transcribe_audio(read_body(handler, MAX_AUDIO_BYTES), handler.headers.get('Content-Type', '')))
    if path == '/api/lounge/chat':
        if handler.headers.get('Content-Type', '').split(';')[0] != 'application/json':
            raise ValueError('JSON required')
        value = json.loads(read_body(handler, 18000))
        if not isinstance(value, dict):
            raise ValueError('JSON object required')
        return send(handler, 200, chat(handler, value))
    raise ValueError('Unknown Lounge action')
