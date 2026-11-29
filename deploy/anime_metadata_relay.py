#!/usr/bin/env python3
"""Private authenticated relay for the three public anime metadata providers."""
import hmac
import json
import os
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIMIT = 2_000_000
SLOTS = threading.BoundedSemaphore(4)

def upstream(method, target):
    value = urllib.parse.urlsplit(target)
    if value.scheme or value.netloc or value.fragment or len(target) > 2048:
        raise ValueError('Invalid metadata path')
    if method == 'GET' and value.path.startswith('/poster/') and not value.query:
        path = value.path[len('/poster'):]
        if re.fullmatch(r'/(?:r/[0-9]+/)?pic/cover/[a-zA-Z0-9_./-]+', path) and not any(part in ('.', '..') for part in path.split('/')):
            return 'https://lain.bgm.tv' + path
        raise ValueError('Invalid poster path')
    paths = [
        ('bangumi', 'https://api.bgm.tv', 'GET', r'/v0/subjects/[1-9][0-9]*(?:/subjects)?'),
        ('bangumi', 'https://api.bgm.tv', 'GET', r'/v0/episodes'),
        ('bangumi', 'https://api.bgm.tv', 'POST', r'/v0/search/subjects'),
        ('animethemes', 'https://rs.animethemes.moe', 'POST', r'/graphql'),
        ('jikan', 'https://api.jikan.moe', 'GET', r'/v4/anime/[1-9][0-9]*(?:/themes)?'),
    ]
    for provider, origin, allowed, pattern in paths:
        prefix = '/' + provider
        if method == allowed and value.path.startswith(prefix) and re.fullmatch(pattern, value.path[len(prefix):]):
            return origin + value.path[len(prefix):] + ('?' + value.query if value.query else '')
    raise ValueError('Unsupported metadata operation')

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def setup(self):
        self.request.settimeout(10)
        super().setup()
    def log_message(self, *args):
        pass
    def answer(self, status, body, content_type='application/json', retry_after=None):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        if retry_after is not None:
            self.send_header('Retry-After', str(retry_after))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Connection', 'close')
        self.end_headers()
        self.close_connection = True
        self.wfile.write(body)
    def handle_metadata(self):
        self.connection.settimeout(10)
        if not hmac.compare_digest(self.headers.get('X-QGroup-Metadata-Key', '').encode('utf-8'), self.server.metadata_key.encode('ascii')):
            self.answer(403, b'{"error":"forbidden"}'); return
        try:
            url = upstream(self.command, self.path)
            length = int(self.headers.get('Content-Length', '0'))
            if length < 0 or length > 8192 or self.headers.get('Transfer-Encoding'):
                raise ValueError('Invalid request length')
            body = self.rfile.read(length) if length else None
            if self.command == 'POST':
                json.loads(body or b'')
        except (ValueError, OSError):
            self.answer(400, b'{"error":"unsupported request"}'); return
        if not SLOTS.acquire(blocking=False):
            self.answer(503, b'{"error":"busy"}'); return
        try:
            request = urllib.request.Request(url, data=body, method=self.command, headers={
                'User-Agent': 'lyangjyehaur/QGroup/0.2 (https://github.com/lyangjyehaur/jmusic-qgroup)',
                'Accept': 'image/jpeg,image/png,image/webp' if self.path.startswith('/poster/') else 'application/json', 'Content-Type': 'application/json',
            })
            with urllib.request.build_opener(NoRedirect).open(request, timeout=8) as response:
                image = self.path.startswith('/poster/')
                content_type = response.headers.get('Content-Type', '').split(';')[0].lower()
                allowed = ['image/jpeg', 'image/png', 'image/webp'] if image else ['application/json']
                if content_type not in allowed:
                    raise ValueError('Invalid source response')
                limit = 4_000_000 if image else LIMIT
                raw = response.read(limit + 1)
                if len(raw) > limit or not raw:
                    raise ValueError('Source response too large')
                if not image:
                    json.loads(raw)
                self.answer(200, raw, content_type)
        except urllib.error.HTTPError as error:
            if error.code == 429:
                retry = error.headers.get('Retry-After', '30')
                self.answer(429, b'{"error":"source rate limited"}', retry_after=min(300, max(1, int(retry))) if retry.isdigit() else 30)
            else:
                self.answer(502, b'{"error":"metadata unavailable"}')
        except (ValueError, OSError, urllib.error.URLError):
            self.answer(502, b'{"error":"metadata unavailable"}')
        finally:
            SLOTS.release()
    do_GET = handle_metadata
    do_POST = handle_metadata

if __name__ == '__main__':
    key = os.environ.get('QGROUP_METADATA_KEY', '')
    if not re.fullmatch(r'[a-f0-9]{64}', key):
        raise SystemExit('A private metadata relay key is required')
    address = os.environ['QGROUP_METADATA_BIND']
    server = ThreadingHTTPServer((address, int(os.environ.get('QGROUP_METADATA_PORT', '8793'))), Handler)
    server.metadata_key = key
    server.daemon_threads = True
    server.serve_forever()
