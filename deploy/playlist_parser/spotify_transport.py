"""SpotifyScraper transport over a separately authenticated private relay."""
import ipaddress
import json
import time
from urllib.parse import urlsplit

import httpx

from .spotify_policy import MAX_BODY, MAX_RESPONSE, validate_request
from .errors import ParseError


class RelayTransport:
    def __init__(self, endpoint, token):
        p = urlsplit(endpoint)
        if (p.scheme != "http" or p.username or p.password or p.query or p.fragment
                or p.path not in {"", "/"} or not ipaddress.ip_address(p.hostname).is_private
                or len(token) < 32):
            raise ValueError("invalid private relay configuration")
        self.endpoint = endpoint.rstrip("/") + "/v1/get"
        self.token = token
        self.client = httpx.Client(timeout=httpx.Timeout(30, connect=5), follow_redirects=False, trust_env=False)
        self.last_error = None

    def get(self, url, *, headers=None):
        self.last_error = None
        try:
            return self._get(url, headers=headers)
        except httpx.TimeoutException:
            self.last_error = ParseError("relay_timeout", status=504)
        except httpx.RequestError:
            self.last_error = ParseError("relay_unavailable", status=502)
        except ParseError as exc:
            self.last_error = exc
        raise self.last_error from None

    def _get(self, url, *, headers=None):
        clean = validate_request(url, dict(headers or {}))
        payload = json.dumps({"url": url, "headers": clean}).encode()
        if len(payload) > MAX_BODY:
            raise ValueError("relay request too large")
        for attempt in range(2):
            with self.client.stream("POST", self.endpoint, content=payload,
                                    headers={"Authorization": "Bearer " + self.token, "Content-Type": "application/json"}) as response:
                if response.status_code in {401, 403}:
                    raise ParseError("relay_auth", status=502)
                if response.status_code == 429:
                    raise ParseError("relay_busy", status=429)
                if response.status_code == 502:
                    raise ParseError("relay_upstream", status=502)
                if response.status_code != 200:
                    raise ParseError("relay_unavailable", status=502)
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE:
                        raise ParseError("upstream_too_large", "Spotify response too large", 502)
                try:
                    status = int(response.headers["x-spotify-status"])
                    if not 100 <= status <= 599:
                        raise ValueError()
                except (KeyError, ValueError):
                    raise ParseError("relay_protocol", status=502) from None
                result = httpx.Response(status, content=bytes(body), headers={
                    "content-type": response.headers.get("content-type", "application/octet-stream")})
            if status not in {403, 429, 502, 503} or attempt == 1:
                code = ("upstream_rate_limited" if status == 429 else "upstream_blocked" if status in {401, 403}
                        else "playlist_not_found" if status == 404 else "upstream_error" if status >= 500
                        else "upstream_changed" if status >= 400 else None)
                if code:
                    self.last_error = ParseError(code, status=404 if status == 404 else 502)
                return result
            time.sleep(1)

    def close(self):
        self.client.close()
