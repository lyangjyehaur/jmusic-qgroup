"""SpotifyScraper transport over a separately authenticated private relay."""
import ipaddress
import json
import time
from urllib.parse import urlsplit

import httpx

from .spotify_policy import MAX_BODY, MAX_RESPONSE, validate_request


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

    def get(self, url, *, headers=None):
        clean = validate_request(url, dict(headers or {}))
        payload = json.dumps({"url": url, "headers": clean}).encode()
        if len(payload) > MAX_BODY:
            raise ValueError("relay request too large")
        for attempt in range(2):
            with self.client.stream("POST", self.endpoint, content=payload,
                                    headers={"Authorization": "Bearer " + self.token, "Content-Type": "application/json"}) as response:
                if response.status_code != 200:
                    raise ValueError("Spotify relay unavailable")
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE:
                        raise ValueError("Spotify response too large")
                status = int(response.headers["x-spotify-status"])
                result = httpx.Response(status, content=bytes(body), headers={
                    "content-type": response.headers.get("content-type", "application/octet-stream")})
            if status not in {403, 429, 502, 503} or attempt == 1:
                return result
            time.sleep(1)

    def close(self):
        self.client.close()
