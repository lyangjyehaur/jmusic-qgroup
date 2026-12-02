"""Bounded private Spotify playlist GET relay; no cookies, storage or logs."""
import hmac
import json
import os
import socket
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .spotify_policy import MAX_BODY, MAX_RESPONSE, validate_request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url, headers):
    headers = dict(headers, **{"User-Agent": "Mozilla/5.0", "Accept": "*/*", "Accept-Encoding": "identity"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    started = time.monotonic()
    try:
        response = opener.open(urllib.request.Request(url, headers=headers), timeout=8)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        if 300 <= response.status < 400:
            raise ValueError("redirect rejected")
        body = bytearray()
        while True:
            remaining = 25 - (time.monotonic() - started)
            if remaining <= 0:
                raise TimeoutError()
            response.fp.raw._sock.settimeout(min(8, remaining))
            chunk = response.read1(65536)
            if not chunk:
                break
            body.extend(chunk)
            if len(body) > MAX_RESPONSE:
                raise ValueError("response too large")
        return response.status, response.headers.get("Content-Type", "application/octet-stream"), bytes(body)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 4

    def __init__(self, address, token, allowed, commit):
        self.token, self.allowed, self.commit = token, allowed, commit
        self.slots = threading.BoundedSemaphore(4)
        self.active = threading.BoundedSemaphore(2)
        super().__init__(address, Handler)

    def verify_request(self, request, address):
        return address[0] in self.allowed

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()


class Handler(BaseHTTPRequestHandler):
    server_version = "PlaylistRelay"

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def log_message(self, *args):
        pass

    def send(self, status, body, content_type="application/json", upstream=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        if upstream is not None:
            self.send_header("X-Spotify-Status", str(upstream))
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def do_GET(self):
        if self.path != "/health":
            self.send(404, b'{}')
            return
        self.send(200, json.dumps({"ok": True, "sourceCommit": self.server.commit, "database": False}).encode())

    def do_POST(self):
        values = self.headers.get_all("Authorization", [])
        expected = ("Bearer " + self.server.token).encode()
        if len(values) != 1 or not hmac.compare_digest(values[0].encode(), expected):
            self.send(401, b'{}')
            return
        if self.path != "/v1/get":
            self.send(404, b'{}')
            return
        lengths = self.headers.get_all("Content-Length", [])
        if (self.headers.get("Transfer-Encoding") or len(lengths) != 1
                or not lengths[0].isdigit() or not 1 <= int(lengths[0]) <= MAX_BODY):
            self.send(413, b'{}')
            return
        if self.headers.get("Content-Type") != "application/json":
            self.send(415, b'{}')
            return
        try:
            # Socket timeout plus a wall-clock bound prevents a drip-fed body.
            deadline = time.monotonic() + 5
            raw = bytearray()
            length = int(lengths[0])
            while len(raw) < length:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError()
                self.connection.settimeout(remaining)
                part = self.rfile.read1(length - len(raw))
                if not part:
                    raise ValueError()
                raw.extend(part)
            payload = json.loads(raw)
            if not isinstance(payload, dict) or set(payload) != {"url", "headers"}:
                raise ValueError()
            headers = validate_request(payload["url"], payload["headers"])
        except (ValueError, TypeError, KeyError, socket.timeout):
            self.send(422, b'{}')
            return
        if not self.server.active.acquire(blocking=False):
            self.send(429, b'{}')
            return
        try:
            status, content_type, body = fetch(payload["url"], headers)
            self.connection.settimeout(5)
            self.send(200, body, content_type, status)
        except (OSError, ValueError):
            self.send(502, b'{}')
        finally:
            self.server.active.release()


def main():
    token = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "relay-token").read_text().strip()
    if len(token) < 32:
        raise ValueError("relay credential missing")
    Server((os.environ["SPOTIFY_RELAY_BIND"], 8797), token,
           set(os.environ["SPOTIFY_RELAY_ALLOWED_IPS"].split(",")), os.environ["SOURCE_COMMIT"]).serve_forever()


if __name__ == "__main__":
    main()
