#!/usr/bin/env python3
"""Private fixed-origin reverse proxy with durable public-data cache and bounded refresh."""
import concurrent.futures
import hashlib
import hmac
import http.client
import json
import os
import re
import socket
import sqlite3
import ssl
import threading
import time
import uuid
import urllib.parse
from dataclasses import dataclass
from typing import Optional
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIMIT = 2_000_000
USER_AGENT = 'lyangjyehaur/QGroup/0.3 (https://github.com/lyangjyehaur/jmusic-qgroup)'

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


@dataclass
class Result:
    status: int
    body: bytes
    content_type: str = 'application/json'
    cache: str = 'MISS'
    error: Optional[str] = None
    upstream_status: Optional[int] = None
    retry_after: Optional[int] = None


def failure(kind, status=502, upstream_status=None, retry_after=None):
    return Result(status, json.dumps({'error': kind}).encode(), error=kind,
                  upstream_status=upstream_status, retry_after=retry_after)


def retry_seconds(value, now=None):
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        try:
            seconds = parsedate_to_datetime(value).timestamp() - (time.time() if now is None else now)
        except (TypeError, ValueError, OverflowError):
            seconds = 30
    if not 0 <= seconds <= 86400:
        seconds = 30
    return max(1, min(300, int(seconds + .999)))


class PublicCache:
    """Only successful public bytes. Keys include the complete POST body; no queries in logs."""
    def __init__(self, path, max_bytes=96 * 1024 * 1024):
        self.lock = threading.RLock()
        self.max_bytes = max_bytes
        self.db = sqlite3.connect(path, check_same_thread=False, timeout=2)
        self.db.execute('PRAGMA auto_vacuum=FULL')
        self.db.execute('PRAGMA journal_mode=DELETE')
        self.db.execute('PRAGMA busy_timeout=2000')
        self.db.execute('CREATE TABLE IF NOT EXISTS cache(key TEXT PRIMARY KEY,body BLOB NOT NULL,mime TEXT NOT NULL,created REAL NOT NULL,accessed REAL NOT NULL)')
        self.db.execute('DELETE FROM cache WHERE created<?', (time.time() - 7*86400,))
        self.db.commit()

    def get(self, key, now):
        with self.lock:
            row = self.db.execute('SELECT body,mime,created FROM cache WHERE key=?', (key,)).fetchone()
            if row:
                self.db.execute('UPDATE cache SET accessed=? WHERE key=?', (now, key))
                self.db.commit()
            return row

    def put(self, key, result, now):
        if result.status != 200:
            return
        with self.lock:
            self.db.execute('DELETE FROM cache WHERE created<?', (now - 7 * 86400,))
            self.db.execute('INSERT OR REPLACE INTO cache VALUES(?,?,?,?,?)',
                            (key, result.body, result.content_type, now, now))
            total, count = self.db.execute('SELECT coalesce(sum(length(body)),0),count(*) FROM cache').fetchone()
            while total > self.max_bytes or count > 5000:
                oldest = self.db.execute('SELECT key,length(body) FROM cache ORDER BY accessed,key LIMIT 1').fetchone()
                self.db.execute('DELETE FROM cache WHERE key=?', (oldest[0],))
                total -= oldest[1]
                count -= 1
            self.db.commit()

    def close(self):
        self.db.close()


class Transport:
    """One TLS connection per source per worker, reused; never follows a redirect."""
    def __init__(self):
        self.local = threading.local()
        self.connections = set()
        self.lock = threading.Lock()

    def drop(self, host, connection):
        connection.close()
        with self.lock:
            self.connections.discard(connection)
        getattr(self.local, 'connections', {}).pop(host, None)

    def __call__(self, method, url, body, timeout):
        value = urllib.parse.urlsplit(url)
        connections = getattr(self.local, 'connections', None)
        if connections is None:
            connections = self.local.connections = {}
        connection = connections.get(value.hostname)
        if connection is None:
            connection = http.client.HTTPSConnection(value.hostname, timeout=timeout, context=ssl.create_default_context())
            connections[value.hostname] = connection
            with self.lock:
                self.connections.add(connection)
        connection.timeout = timeout
        if connection.sock:
            connection.sock.settimeout(timeout)
        image = value.hostname == 'lain.bgm.tv'
        started = time.monotonic()
        try:
            connection.request(method, value.path + ('?' + value.query if value.query else ''), body=body,
                               headers={'User-Agent': USER_AGENT, 'Accept': 'image/jpeg,image/png,image/webp' if image else 'application/json',
                                        'Content-Type': 'application/json'})
            remaining = timeout - (time.monotonic() - started)
            if remaining <= 0:
                raise TimeoutError()
            if connection.sock:
                connection.sock.settimeout(remaining)
            response = connection.getresponse()
            if response.status != 200:
                status = response.status
                retry = retry_seconds(response.getheader('Retry-After')) if status == 429 else None
                self.drop(value.hostname, connection)
                if status == 429:
                    return failure('rate_limited', 429, status, retry)
                if status in (404, 403):
                    return failure('source_not_found' if status == 404 else 'source_forbidden', status, status)
                return failure('source_http_error', 502, status)
            mime = (response.getheader('Content-Type') or '').split(';')[0].lower()
            allowed = ['image/jpeg', 'image/png', 'image/webp'] if image else ['application/json']
            if mime not in allowed:
                raise ValueError('invalid_content_type')
            limit = 4_000_000 if image else LIMIT
            if int(response.getheader('Content-Length') or 0) > limit:
                raise ValueError('response_too_large')
            chunks, size = [], 0
            while True:
                remaining = timeout - (time.monotonic() - started)
                if remaining <= 0:
                    raise TimeoutError()
                if connection.sock:
                    connection.sock.settimeout(remaining)
                chunk = response.read1(min(65536, limit + 1 - size))
                if not chunk:
                    break
                chunks.append(chunk)
                size += len(chunk)
                if size > limit:
                    raise ValueError('response_too_large')
            raw = b''.join(chunks)
            if not raw:
                raise ValueError('empty_response')
            if not image:
                json.loads(raw)
            return Result(200, raw, mime, upstream_status=200)
        except (TimeoutError, socket.timeout):
            self.drop(value.hostname, connection)
            return failure('upstream_timeout', 504)
        except ssl.SSLError:
            self.drop(value.hostname, connection)
            return failure('tls_error')
        except socket.gaierror:
            self.drop(value.hostname, connection)
            return failure('dns_error')
        except (ConnectionError, http.client.HTTPException, OSError):
            self.drop(value.hostname, connection)
            return failure('connection_error')
        except (ValueError, UnicodeError):
            self.drop(value.hostname, connection)
            return failure('invalid_response')

    def close(self):
        with self.lock:
            for connection in self.connections:
                connection.close()
            self.connections.clear()


class CachedProxy:
    def __init__(self, cache, fetcher=None, interval=1.0, wait=8.0, upstream_timeout=6.0, log=None):
        self.cache = cache
        self.fetcher = fetcher or Transport()
        self.interval = interval
        self.wait = wait
        self.upstream_timeout = upstream_timeout
        self.log = log or (lambda value: print(json.dumps(value), flush=True))
        self.lock = threading.RLock()
        self.pending = {}
        self.next_start = {}
        self.cooldown = {}
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=2, thread_name_prefix='metadata')

    def acquire(self, host, deadline):
        with self.lock:
            now = time.monotonic()
            if self.cooldown.get(host, 0) > now:
                return failure('rate_limited', 429, 429, retry_seconds(self.cooldown[host] - now))
            at = max(now, self.next_start.get(host, 0))
            if at + .2 >= deadline:
                return failure('queue_timeout', 503, retry_after=2)
            self.next_start[host] = at + self.interval
        time.sleep(max(0, at - time.monotonic()))
        with self.lock:
            if self.cooldown.get(host, 0) > time.monotonic():
                return failure('rate_limited', 429, 429, retry_seconds(self.cooldown[host] - time.monotonic()))
        return None

    def refresh(self, key, method, url, body, deadline, operation):
        started = time.monotonic()
        host = urllib.parse.urlsplit(url).hostname
        result = failure('queue_timeout', 503, retry_after=2)
        attempts = 0
        try:
            for attempt in range(2):
                rejected = self.acquire(host, deadline)
                if rejected:
                    result = rejected
                    break
                remaining = deadline - time.monotonic()
                if remaining <= .2:
                    break
                attempts += 1
                attempt_started = time.monotonic()
                result = self.fetcher(method, url, body, min(self.upstream_timeout, remaining))
                self.log({'event': 'anime_upstream_attempt', 'job': key[:16], 'provider': host, 'operation': operation, 'attempt': attempts, 'status': result.status, 'upstreamStatus': result.upstream_status, 'error': result.error, 'durationMs': round((time.monotonic()-attempt_started)*1000)})
                if result.status == 429:
                    with self.lock:
                        self.cooldown[host] = time.monotonic() + (result.retry_after or 30)
                    break
                if result.status == 200:
                    self.cache.put(key, result, time.time())
                    break
                # Replay only these fixed read operations, only after a fast transient failure.
                if result.error not in ('connection_error', 'dns_error', 'tls_error', 'upstream_timeout', 'source_http_error') or deadline - time.monotonic() < 1.5 or attempt:
                    break
            self.log({'event': 'anime_upstream', 'provider': host, 'operation': operation,
                      'status': result.status, 'upstreamStatus': result.upstream_status,
                      'error': result.error, 'attempts': attempts, 'durationMs': round((time.monotonic()-started)*1000)})
            return result
        except Exception:
            self.log({'event': 'anime_upstream', 'provider': host, 'operation': operation, 'error': 'proxy_internal_error'})
            return failure('proxy_internal_error')

    def get(self, method, target, body=None):
        url = upstream(method, target)
        if body:
            parsed = json.loads(body)
            if not isinstance(parsed, dict):
                raise ValueError('Expected public query object')
            body = json.dumps(parsed, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
        query = urllib.parse.urlsplit(url)
        normalized_url = urllib.parse.urlunsplit((query.scheme, query.netloc, query.path,
                         urllib.parse.urlencode(sorted(urllib.parse.parse_qsl(query.query, keep_blank_values=True))), ''))
        key = hashlib.sha256(method.encode() + b'\0' + normalized_url.encode() + b'\0' + (body or b'')).hexdigest()
        now = time.time()
        cached = self.cache.get(key, now)
        ttl, stale = (300, 86400) if method == 'POST' else (86400, 7*86400)
        operation = 'poster' if query.hostname == 'lain.bgm.tv' else 'search' if '/search/' in query.path else 'tracks' if query.path.endswith('/episodes') else 'relations' if query.path.endswith('/subjects') else 'subject' if '/subjects/' in query.path else 'themes'
        if cached and now - cached[2] <= ttl:
            return Result(200, cached[0], cached[1], 'HIT')
        usable_stale = cached and now - cached[2] <= stale
        with self.lock:
            future = self.pending.get(key)
            if future is None:
                if len(self.pending) >= 16:
                    return Result(200, cached[0], cached[1], 'STALE') if usable_stale else failure('queue_full', 503, retry_after=2)
                deadline = time.monotonic() + self.wait - .2
                future = self.pool.submit(self.refresh, key, method, url, body, deadline, operation)
                self.pending[key] = future
                future.add_done_callback(lambda done: self.finished(key, done))
        if usable_stale:
            return Result(200, cached[0], cached[1], 'STALE')
        try:
            return future.result(timeout=self.wait)
        except concurrent.futures.TimeoutError:
            return failure('queue_timeout', 503, retry_after=2)

    def finished(self, key, future):
        with self.lock:
            if self.pending.get(key) is future:
                self.pending.pop(key, None)

    def close(self):
        self.pool.shutdown(wait=True, cancel_futures=True)
        if hasattr(self.fetcher, 'close'):
            self.fetcher.close()
        self.cache.close()


class ProxyServer(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, *args, **kwargs):
        self.request_slots = threading.BoundedSemaphore(16)
        super().__init__(*args, **kwargs)

    def process_request(self, request, address):
        if not self.request_slots.acquire(blocking=False):
            request.close()
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.request_slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.request_slots.release()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def setup(self):
        self.request.settimeout(10)
        super().setup()
    def log_message(self, *args):
        pass
    def answer(self, result, request_id):
        self.send_response(result.status)
        self.send_header('Content-Type', result.content_type)
        self.send_header('Content-Length', str(len(result.body)))
        self.send_header('Connection', 'close')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-QGroup-Request-ID', request_id)
        self.send_header('X-QGroup-Cache', result.cache)
        if result.error:
            self.send_header('X-QGroup-Error', result.error)
        if result.retry_after is not None:
            self.send_header('Retry-After', str(result.retry_after))
        self.end_headers()
        self.close_connection = True
        try:
            self.wfile.write(result.body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def handle_metadata(self):
        request_id = uuid.uuid4().hex
        started = time.monotonic()
        if not hmac.compare_digest(self.headers.get('X-QGroup-Metadata-Key', '').encode('utf-8'), self.server.metadata_key.encode('ascii')):
            self.answer(failure('forbidden', 403), request_id)
            return
        if self.headers.get('Cookie') or self.headers.get('Authorization'):
            self.answer(failure('credentials_not_allowed', 400), request_id)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if length < 0 or length > 8192 or self.headers.get('Transfer-Encoding'):
                raise ValueError('Invalid request length')
            body = self.rfile.read(length) if length else None
            if len(body or b'') != length or self.command == 'GET' and body:
                raise ValueError('Unexpected body')
            if self.command == 'POST' and not body:
                raise ValueError('Missing public query')
            result = self.server.proxy.get(self.command, self.path, body)
        except (ValueError, OSError):
            result = failure('unsupported_request', 400)
        except Exception:
            result = failure('proxy_internal_error')
        self.answer(result, request_id)
        # No URL, search terms, cookies, credentials, IP addresses or response bodies.
        print(json.dumps({'event': 'anime_proxy_request', 'requestId': request_id, 'method': self.command,
                          'status': result.status, 'cache': result.cache, 'error': result.error,
                          'durationMs': round((time.monotonic()-started)*1000)}), flush=True)
    do_GET = handle_metadata
    do_POST = handle_metadata


if __name__ == '__main__':
    key = os.environ.get('QGROUP_METADATA_KEY', '')
    if not re.fullmatch(r'[a-f0-9]{64}', key):
        raise SystemExit('A private metadata relay key is required')
    root = os.environ.get('STATE_DIRECTORY', '/var/lib/qgroup-anime-metadata')
    os.makedirs(root, mode=0o700, exist_ok=True)
    server = ProxyServer((os.environ['QGROUP_METADATA_BIND'], int(os.environ.get('QGROUP_METADATA_PORT', '8793'))), Handler)
    server.metadata_key = key
    server.proxy = CachedProxy(PublicCache(os.path.join(root, 'public-cache.sqlite3')))
    try:
        server.serve_forever()
    finally:
        server.server_close()
        server.proxy.close()
