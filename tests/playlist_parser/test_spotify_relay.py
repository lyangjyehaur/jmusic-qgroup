import json
import sys
import threading
from urllib.parse import urlencode

import httpx
import pytest

sys.path.insert(0, "deploy")
from playlist_parser import spotify_relay as relay
from playlist_parser.spotify_policy import validate_request
from playlist_parser.spotify_transport import RelayTransport

ID = "37i9dQZF1DXcBWIGoYBM5M"
EMBED = "https://open.spotify.com/embed/playlist/" + ID
TOKEN = "a" * 64


def query(offset=0):
    return "https://api-partner.spotify.com/pathfinder/v1/query?" + urlencode({
        "operationName": "fetchPlaylist",
        "variables": json.dumps({"uri": "spotify:playlist:" + ID, "offset": offset,
                                 "limit": 100, "enableWatchFeedEntrypoint": False}),
        "extensions": json.dumps({"persistedQuery": {"version": 1,
            "sha256Hash": "a65e12194ed5fc443a1cdebed5fabe33ca5b07b987185d63c72483867ad13cb4"}})})


@pytest.mark.parametrize("url,headers", [
    ("https://127.0.0.1/", {}), (EMBED.replace("open.spotify.com", "open.spotify.com.evil.example"), {}),
    (EMBED.replace("https://", "http://"), {}), (EMBED.replace("open.spotify.com", "x@open.spotify.com"), {}),
    (EMBED.replace("open.spotify.com", "open.spotify.com:443"), {}),
    (EMBED + "?url=http://127.0.0.1", {}), (EMBED.replace("/playlist/", "/track/"), {}),
    (EMBED, {"Cookie": "private"}), (EMBED, {"Authorization": "Bearer private"}),
    (EMBED, {"Accept-Language": "en\r\nHost: evil"}),
    (query(True), {"Authorization": "Bearer anonymous"}),
    (query().replace("fetchPlaylist", "mutation"), {"Authorization": "Bearer anonymous"}),
    (query().replace("a65e1219", "b65e1219"), {"Authorization": "Bearer anonymous"}),
])
def test_relay_policy_rejects_unsafe_reads(url, headers):
    with pytest.raises((ValueError, TypeError)):
        validate_request(url, headers)


def test_policy_accepts_playlist_pagination():
    assert validate_request(EMBED, {}) == {}
    assert validate_request(query(100), {"Authorization": "Bearer anonymous"})["app-platform"] == "WebPlayer"


@pytest.fixture
def running_relay(monkeypatch):
    calls = []
    def fetch(url, headers):
        calls.append((url, headers))
        return 200, "application/json", b'{"data":{}}'
    monkeypatch.setattr(relay, "fetch", fetch)
    server = relay.Server(("127.0.0.1", 0), TOKEN, {"127.0.0.1"}, "test")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield "http://127.0.0.1:" + str(server.server_port), calls, server
    server.shutdown()
    server.server_close()
    thread.join()


def test_relay_authorization_and_get_only(running_relay):
    base, calls, server = running_relay
    with httpx.Client(trust_env=False) as client:
        assert client.get(base + "/health").json()["database"] is False
        payload = {"url": EMBED, "headers": {}}
        assert client.post(base + "/v1/get", json=payload).status_code == 401
        auth = {"Authorization": "Bearer " + TOKEN}
        assert client.post(base + "/v1/get", json={"url": "https://127.0.0.1", "headers": {}}, headers=auth).status_code == 422
        assert client.post(base + "/v1/get", content=b"x" * 12289, headers=auth).status_code == 413
        assert client.put(base + "/v1/get", json=payload, headers=auth).status_code == 501
        assert calls == []
        assert client.post(base + "/v1/get", json=payload, headers=auth).headers["x-spotify-status"] == "200"
        assert calls == [(EMBED, {})]
        server.active.acquire()
        server.active.acquire()
        try:
            assert client.post(base + "/v1/get", json=payload, headers=auth).status_code == 429
        finally:
            server.active.release()
            server.active.release()


def test_transport_separates_service_and_anonymous_tokens(running_relay):
    base, calls, _ = running_relay
    transport = RelayTransport(base, TOKEN)
    try:
        response = transport.get(query(100), headers={"Authorization": "Bearer anonymous"})
        assert response.json() == {"data": {}}
        assert calls[0][1]["authorization"] == "Bearer anonymous"
        assert TOKEN not in json.dumps(calls)
    finally:
        transport.close()


def test_transport_enforces_response_bound(monkeypatch):
    from playlist_parser import spotify_transport as transport_module
    monkeypatch.setattr(transport_module, "MAX_RESPONSE", 5)
    transport = RelayTransport("http://127.0.0.1:8797", TOKEN)
    transport.client.close()
    transport.client = httpx.Client(transport=httpx.MockTransport(
        lambda req: httpx.Response(200, headers={"X-Spotify-Status": "200"}, content=b"123456")))
    try:
        with pytest.raises(ValueError, match="too large"):
            transport.get(EMBED)
    finally:
        transport.close()


def test_upstream_redirect_is_rejected(monkeypatch):
    class Response:
        status = 302
        def __enter__(self): return self
        def __exit__(self, *args): pass
    class Opener:
        def open(self, *args, **kwargs): return Response()
    monkeypatch.setattr(relay.urllib.request, "build_opener", lambda *args: Opener())
    with pytest.raises(ValueError, match="redirect"):
        relay.fetch(EMBED, {})
