"""The distributable is self-contained and serves public assets without Fabric."""
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
import zipfile

import pytest

ROOT = Path(__file__).resolve().parents[1]


def module(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture
def package(tmp_path):
    builder = module(ROOT / 'tools/package_mercury_mix.py', 'mix_package')
    archive = builder.build(tmp_path / 'Mix.zip')
    with zipfile.ZipFile(archive) as z:
        z.extractall(tmp_path)
        assert (z.getinfo('Mercury Mix/Start Mercury Mix.command').external_attr >> 16) & 0o111
    return tmp_path / 'Mercury Mix'


def test_package_is_complete_and_has_no_personal_data(package):
    manifest = json.loads((package / 'build.json').read_text())
    for name, digest in manifest['files'].items():
        assert hashlib.sha256((package / name).read_bytes()).hexdigest() == digest
    html = (package / 'index.html').read_text()
    assert 'name="mercury-standalone" content="true"' in html
    assert 'Back to Fabric' not in html
    for name in re.findall(r'(?:src|href)="(\./assets/[^\"]+)"', html):
        assert (package / name).is_file()
        # Relative URLs also work on a static host under a subdirectory.
        assert urllib.parse.urljoin('https://example.org/music/', name).startswith('https://example.org/music/assets/')
    for name in ('mercury-mix-worklet.js', 'mercury-studio-worklet.js'):
        assert (package / 'assets' / name).is_file()
    paths = {str(p.relative_to(package)) for p in package.rglob('*') if p.is_file()}
    assert paths == set(manifest['files']) | {'build.json'}
    assert not any(p.endswith(('.mercury', '.wav', '.json')) for p in paths - {'build.json'})
    assert not any('localStorage.setItem(' in p.read_text() and 'jreno' in p.read_text() for p in (package / 'assets').glob('*.js'))


def test_launcher_serves_worklets_and_rejects_api_uploads_and_traversal(package, monkeypatch):
    server_module = module(package / 'serve.py', 'mix_server')
    server = server_module.ThreadingHTTPServer(('127.0.0.1', 0), server_module.Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = 'http://127.0.0.1:' + str(server.server_port)
    try:
        for path in ('/', '/README.txt', '/assets/mercury-mix-worklet.js', '/assets/mercury-studio-worklet.js'):
            with urllib.request.urlopen(origin + path) as response:
                assert response.status == 200
                assert "connect-src 'self'" in response.headers['Content-Security-Policy']
                if path.endswith('.js'):
                    assert response.headers['Content-Type'].startswith('text/javascript')
        for path in ('/serve.py', '/build.json', '/api/mix/library', '/assets/../serve.py', '/%2e%2e/serve.py'):
            with pytest.raises(urllib.error.HTTPError) as exc:
                urllib.request.urlopen(origin + path)
            assert exc.value.code == 404
        with pytest.raises(urllib.error.HTTPError) as exc:
            urllib.request.urlopen(urllib.request.Request(origin + '/', data=b'audio', method='POST'))
        assert exc.value.code == 501
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def test_web_only_package_can_be_uploaded_without_python(tmp_path):
    builder = module(ROOT / 'tools/package_mercury_mix.py', 'mix_web_package')
    archive = builder.build(tmp_path / 'Web.zip', web_only=True)
    with zipfile.ZipFile(archive) as z:
        paths = {n.removeprefix('Mercury Mix/') for n in z.namelist()}
        assert {'index.html', 'README.txt', 'build.json'} <= paths
        assert not any(p.endswith(('.py', '.command', '.bat')) for p in paths)
        html = z.read('Mercury Mix/index.html').decode()
        assert 'quick-start-dismiss' in html and 'quick-start-open' in html
        assert 'quick-start-midi' in html and 'quick-start-music' in html
        assert 'HOSTING ON YOUR OWN WEBSITE' in z.read('Mercury Mix/README.txt').decode()
        manifest = json.loads(z.read('Mercury Mix/build.json'))
        for name, digest in manifest['files'].items():
            assert hashlib.sha256(z.read('Mercury Mix/' + name)).hexdigest() == digest
