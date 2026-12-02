import asyncio
import json
import sys
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, "deploy")
from playlist_parser import app as api
from playlist_parser import providers as p


@pytest.mark.parametrize("url,platform,ident", [
    ("https://music.163.com/#/playlist?id=3778678", "netease", "3778678"),
    ("https://y.music.163.com/m/playlist?id=3778678", "netease", "3778678"),
    ("https://y.qq.com/n/ryqq/playlist/7843129912", "qqmusic", "7843129912"),
    ("https://y.qq.com/n/yqq/playsquare/7843129912.html", "qqmusic", "7843129912"),
    ("https://i.y.qq.com/n2/m/share/details/taoge.html?id=7843129912", "qqmusic", "7843129912"),
    ("https://open.spotify.com/intl-zh/playlist/37i9dQZF1DXcBWIGoYBM5M?si=ignore", "spotify", "37i9dQZF1DXcBWIGoYBM5M"),
    ("https://music.apple.com/tw/playlist/example/pl.u-1234ABCD", "apple", "pl.u-1234ABCD"),
])
def test_public_links(url, platform, ident):
    ref = p.parse_ref(url)
    assert (ref.platform, ref.id) == (platform, ident)
    assert "ignore" not in ref.url


@pytest.mark.parametrize("url", [
    "http://music.163.com/playlist?id=1", "https://127.0.0.1/playlist?id=1",
    "https://music.163.com.evil.example/playlist?id=1", "https://music.163.com:22/playlist?id=1",
    "https://secret@music.163.com/playlist?id=1", "file:///etc/passwd",
    "https://open.spotify.com/track/37i9dQZF1DXcBWIGoYBM5M", "https://music.163.com/song?id=1",
    "https://music.apple.com/us/playlist/../../etc/passwd", "https://music.163.com/playlist?id=-1",
])
def test_reject_unsupported_urls(url):
    with pytest.raises(p.ParseError):
        p.parse_ref(url)


def test_shortlink_cannot_redirect_to_private_host(monkeypatch):
    monkeypatch.setattr(p, "request", lambda *args, **kwargs: (302, {"location": "https://127.0.0.1/secret"}, b""))
    with pytest.raises(p.ParseError, match="HTTPS"):
        p.resolve("https://spotify.link/public", None)


def test_missing_netease_song_preserves_position(monkeypatch):
    def call(session, path, data):
        if "playlist" in path:
            return {"playlist": {"name": "list", "trackCount": 3, "trackIds": [{"id": i} for i in [1, 2, 3]],
                                 "tracks": [{"id": 2, "name": "second"}]}}
        return {"songs": [{"id": 3, "name": "third"}]}
    monkeypatch.setattr(p, "netease_call", call)
    result = p.netease(p.PlaylistRef("netease", "1", "https://music.163.com/playlist?id=1"), 500, None)
    assert [t["id"] for t in result["tracks"]] == ["1", "2", "3"]
    assert result["tracks"][0]["available"] is False
    assert result["complete"] is False
    assert result["warnings"]


def test_unknown_total_does_not_claim_complete():
    ref = p.PlaylistRef("spotify", "id", "url")
    result = p.finish(ref, "list", [], None, 500)
    assert result["complete"] is False
    assert result["warnings"]


def test_apple_pagination(monkeypatch):
    ref = p.PlaylistRef("apple", "pl.test", "https://music.apple.com/us/playlist/pl.test")
    first = [{"id": str(i), "attributes": {"name": f"song {i}", "artistName": "artist"}} for i in range(100)]
    second = [{"id": str(i), "attributes": {"name": f"song {i}"}} for i in range(100, 125)]
    monkeypatch.setattr(p, "apple_token", lambda _: "public-test-token")
    responses = iter([
        {"data": [{"attributes": {"name": "list", "trackCount": 125}, "relationships": {"tracks": {
            "data": first, "next": "/v1/catalog/us/playlists/pl.test/tracks?offset=100"}}}]},
        {"data": second},
    ])
    monkeypatch.setattr(p, "json_request", lambda *args, **kwargs: next(responses))
    result = p.apple(ref, 500, None)
    assert result["complete"] and result["returned"] == 125
    assert result["tracks"][100]["id"] == "100"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(api, "TOKEN", "test-" + "a" * 40)
    monkeypatch.setattr(api, "cache_bytes", 0)
    monkeypatch.setattr(api, "waiting", 0)
    monkeypatch.setattr(api, "active", 0)
    monkeypatch.setattr(api, "gate", asyncio.Semaphore(1))
    api.cache.clear()
    with TestClient(api.app) as client:
        yield client


AUTH = {"Authorization": "Bearer test-" + "a" * 40}
PAYLOAD = {"url": "https://music.163.com/playlist?id=3778678", "limit": 500}


def test_health_and_auth(client):
    assert client.get("/health").json()["database"] is False
    assert client.post("/v1/parse", json=PAYLOAD).status_code == 401
    assert client.get("/v1/platforms", headers=AUTH).status_code == 200
    assert client.get("/v1/platforms", headers={"Authorization": b"Bearer \xff"}).status_code == 401


@pytest.mark.parametrize("body", [{}, {"url": "https://127.0.0.1/"}, dict(PAYLOAD, limit=True),
                                 dict(PAYLOAD, limit=2001), dict(PAYLOAD, cookie="secret")])
def test_invalid_requests(client, body):
    assert client.post("/v1/parse", json=body, headers=AUTH).status_code == 422


def test_body_limit(client):
    assert client.post("/v1/parse", content=b"x" * 4097, headers=dict(AUTH, **{"Content-Type": "application/json"})).status_code == 413
    assert client.post("/v1/parse", content="{}", headers=AUTH).status_code == 415


def test_duplicate_requests_share_cached_result(client, monkeypatch):
    calls = []
    async def worker(payload):
        calls.append(payload)
        await asyncio.sleep(0.05)
        return {"ok": True, "data": {"tracks": [], "complete": True}}
    monkeypatch.setattr(api, "run_worker", worker)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post("/v1/parse", json=PAYLOAD, headers=AUTH), range(2)))
    assert all(r.status_code == 200 for r in results)
    assert len(calls) == 1
    assert sorted(r.json()["cached"] for r in results) == [False, True]


def test_full_queue(client, monkeypatch):
    monkeypatch.setattr(api, "waiting", api.MAX_QUEUE)
    assert client.post("/v1/parse", json=PAYLOAD, headers=AUTH).status_code == 429


def test_cache_is_bounded(monkeypatch):
    api.cache.clear()
    monkeypatch.setattr(api, "cache_bytes", 0)
    monkeypatch.setattr(api, "CACHE_MAX_BYTES", 64)
    for i in range(10):
        api.cache_put(i, {"value": "a" * 20})
    assert api.cache_bytes <= 64 and len(api.cache) < 10
    assert api.cache_get(9) is not None


def test_timeout_kills_real_subprocess(monkeypatch):
    spawn = asyncio.create_subprocess_exec
    async def sleeper(*args, **kwargs):
        return await spawn(sys.executable, "-c", "import time; time.sleep(10)", **kwargs)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", sleeper)
    monkeypatch.setattr(api, "DEADLINE", 0.05)
    with pytest.raises(api.HTTPException) as error:
        asyncio.run(api.run_worker(PAYLOAD))
    assert error.value.status_code == 504
    assert not api.workers and api.active == 0
