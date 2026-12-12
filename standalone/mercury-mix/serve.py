#!/usr/bin/env python3
"""Serve only the bundled public files on this computer; no uploads or Fabric API."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
import sys
from pathlib import Path
import urllib.parse
import webbrowser

ROOT = Path(__file__).resolve().parent


class Handler(BaseHTTPRequestHandler):
    def do_HEAD(self):
        self.send_file(head=True)

    def do_GET(self):
        self.send_file()

    def send_file(self, head=False):
        name = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path).lstrip('/') or 'index.html'
        relative = Path(name)
        allowed = name in {'index.html', 'README.txt'} or (relative.parts[:1] == ('assets',) and len(relative.parts) == 2 and relative.suffix in {'.js', '.css'})
        path = ROOT / relative
        if not allowed or '..' in relative.parts or path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(ROOT):
            self.send_error(404, 'Not a bundled Mercury file')
            return
        raw = path.read_bytes()
        content = 'text/javascript' if path.suffix == '.js' else mimetypes.guess_type(path)[0] or 'application/octet-stream'
        self.send_response(200)
        self.send_header('Content-Type', content + '; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        if not head:
            self.wfile.write(raw)

    def log_message(self, *args):
        pass


def main():
    if sys.version_info < (3, 9):
        raise SystemExit('Mercury Mix launcher needs Python 3.9 or newer.')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765, help='Local port; 0 chooses a free port')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    except (OSError, OverflowError) as error:
        parser.exit(1, 'Could not start Mercury Mix: ' + str(error) + '\nTry: python3 serve.py --port 0\n')
    url = 'http://127.0.0.1:' + str(server.server_port) + '/'
    print('Mercury Mix: ' + url + '\nKeep this window open. Press Ctrl-C to stop.', flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
