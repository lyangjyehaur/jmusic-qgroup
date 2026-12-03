import asyncio
import json
import sys
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, "deploy")
from playlist_parser import app as api
from playlist_parser import providers as p
from playlist_parser.spotify_transport import RelayTransport

REF = p.PlaylistRef("apple", "pl.test", "https://music.apple.com/us/playlist/pl.test")
AUTH = {"Authorization": "Bearer " + "a" * 64}
PAYLOAD = {"url": REF.url, "limit": 500}


def html(total=3, country="us", ident="pl.test", disabled=False):
    descriptor = {"kind": "playlist", "identifiers": {"storeAdamID": ident}}
    rows = [{"title": "first", "artistName": "artist", "duration": 1000, "isDisabled": disabled,
             "contentDescriptor": {"kind": "song", "identifiers": {"storeAdamID": "1"}}},
            {"title": "second", "artistName": "artist", "contentDescriptor": {"kind": "song", "identifiers": {"storeAdamID": "2"}}}]
    payload = {"data": [{"data": {"canonicalURL": f"https://music.apple.com/{country}/playlist/{ident}", "sections": [
        {"itemKind": "containerDetailHeaderLockup", "items": [{"title": "list", "trackCount": total, "contentDescriptor": descriptor}]},
        {"itemKind": "trackLockup", "id": "track-list - " + ident, "items": rows},
        {"itemKind": "trackLockup", "id": "recommended", "items": [dict(rows[0], title="must not import")]},
    ]}}]}
    return b'<script id="serialized-server-data">' + json.dumps(payload).encode() + b'</script>'


def test_transient_transport_retries_once_and_closes_success(monkeypatch):
    calls = []
    class Response:
        status_code = 200
        headers = {}
        closed = False
        def iter_content(self): return [b'{}']
        def close(self): self.closed = True
    response = Response()
    class Session:
        def request(self, *args, **kwargs):
            calls.append(kwargs)
            if len(calls) == 1: raise p.requests.exceptions.Timeout("PRIVATE-TOKEN")
            return response
    monkeypatch.setattr(p.time, "sleep", lambda _: None)
    assert p.request(Session(), "GET", REF.url)[2] == b'{}'
    assert len(calls) == 2 and response.closed


@pytest.mark.parametrize("status,code", [(429, "upstream_rate_limited"), (403, "upstream_blocked"), (400, "upstream_changed")])
def test_platform_barriers_are_not_retried(status, code):
    calls = []
    class Response:
        status_code = status
        def iter_content(self): return [b'PRIVATE-TOKEN']
        def close(self): pass
    class Session:
        def request(self, *args, **kwargs): calls.append(1); return Response()
    with pytest.raises(p.ParseError) as error: p.request(Session(), "GET", REF.url)
    assert error.value.code == code and "PRIVATE-TOKEN" not in str(error.value) and len(calls) == 1


@pytest.mark.parametrize("total,complete,disabled", [(3, False, False), (2, True, False), (2, False, True), (None, False, False)])
def test_apple_fallback_identity_and_completeness(monkeypatch, total, complete, disabled):
    def fail(*args): raise p.ParseError("upstream_changed", status=502)
    monkeypatch.setattr(p, "apple_api", fail)
    monkeypatch.setattr(p, "request", lambda *args: (200, {}, html(total=total, disabled=disabled)))
    result = p.apple(REF, 500, None)
    assert result["complete"] is complete and result["returned"] == 2
    assert result["method"] == "apple-web-fallback" and result["fallbackReason"] == "upstream_changed"
    assert result["warnings"] and all(t["name"] != "must not import" for t in result["tracks"])


@pytest.mark.parametrize("body", [b'bad html', html(country="tw"), html(ident="pl.other")])
def test_apple_fallback_rejects_wrong_targets(monkeypatch, body):
    monkeypatch.setattr(p, "request", lambda *args: (200, {}, body))
    with pytest.raises(p.ParseError): p.apple_web(REF, 500, None)


def test_apple_web_follows_only_the_same_playlist_and_region(monkeypatch):
    calls = []
    def redirected(*args):
        calls.append(args[2])
        return (302, {'Location': '/us/playlist/title/pl.test'}, b'') if len(calls) == 1 else (200, {}, html(total=2))
    monkeypatch.setattr(p, 'request', redirected)
    assert p.apple_web(REF, 500, None)['complete']
    assert len(calls) == 2
    monkeypatch.setattr(p, 'request', lambda *args: (302, {'Location': '/cn'}, b''))
    with pytest.raises(p.ParseError) as error: p.apple_web(REF, 500, None)
    assert error.value.code == 'upstream_blocked'


@pytest.mark.parametrize("code", ["playlist_not_found", "upstream_rate_limited", "upstream_too_large"])
def test_no_fallback_for_private_missing_rate_limited_or_oversized(monkeypatch, code):
    def fail(*args): raise p.ParseError(code, status=502)
    monkeypatch.setattr(p, "apple_api", fail)
    monkeypatch.setattr(p, "apple_web", lambda *args: pytest.fail("Fallback must not bypass this restriction"))
    with pytest.raises(p.ParseError) as error: p.apple(REF, 500, None)
    assert error.value.code == code


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(api, "TOKEN", "a" * 64)
    monkeypatch.setattr(api, "gate", asyncio.Semaphore(1))
    monkeypatch.setattr(api, "waiting", 0)
    monkeypatch.setattr(api, "cache_bytes", 0)
    api.metrics.clear(); api.recent_failures.clear(); api.cache.clear()
    with TestClient(api.app) as value: yield value


def test_failure_diagnostics_are_correlated_bounded_private_and_recover(client, monkeypatch, capsys):
    private = "PRIVATE-TOKEN PRIVATE-SONG " + REF.url
    async def fail(payload): return {"ok": False, "error": {"code": "upstream_changed", "message": private, "status": 502}}
    monkeypatch.setattr(api, "run_worker", fail)
    ident = str(uuid.uuid4())
    for _ in range(23):
        response = client.post('/v1/parse', json=PAYLOAD, headers=dict(AUTH, **{"X-Playlist-Diagnostic-Id": ident}))
        assert response.status_code == 502 and response.headers['x-playlist-diagnostic-id'] == ident
        assert private not in response.text
    assert client.get('/v1/diagnostics').status_code == 401
    diagnostic = client.get('/v1/diagnostics', headers=AUTH).json()
    assert len(diagnostic['recentFailures']) == 20 and diagnostic['platforms']['apple']['failures'] == 23
    assert private not in json.dumps(diagnostic) and private not in capsys.readouterr().out
    async def recovered(payload): return {"ok": True, "data": dict(platform="apple", complete=True, tracks=[], method="http")}
    monkeypatch.setattr(api, "run_worker", recovered)
    assert client.post('/v1/parse', json=PAYLOAD, headers=AUTH).status_code == 200
    assert api.metrics['apple']['successes'] == 1 and api.waiting == 0


def test_canonical_cache_deduplicates_share_query(client, monkeypatch):
    calls = []
    async def worker(payload): calls.append(1); return {"ok": True, "data": dict(platform="apple", complete=True, tracks=[], method="http")}
    monkeypatch.setattr(api, "run_worker", worker)
    a = client.post('/v1/parse', json=PAYLOAD, headers=AUTH)
    b = client.post('/v1/parse', json=dict(PAYLOAD, url=REF.url+'?l=zh-TW'), headers=AUTH)
    assert a.status_code == b.status_code == 200 and b.json()['cached'] and len(calls) == 1
    assert api.metrics['apple']['cacheHits'] == 1


def test_partial_cache_expires_soon(monkeypatch):
    api.cache.clear(); monkeypatch.setattr(api, 'cache_bytes', 0)
    monkeypatch.setattr(api.time, 'monotonic', lambda: 100)
    api.cache_put('partial', {'complete': False})
    api.cache_put('complete', {'complete': True})
    assert api.cache['partial'][0] == 160 and api.cache['complete'][0] == 1000


@pytest.mark.parametrize('total,available', [(None, True), (1, False), (0, True)])
def test_exhausted_page_is_not_complete_when_total_unknown_or_inconsistent_or_unavailable(total, available):
    result = p.finish(REF, 'list', [p.song('1', 'song', [], available=available)], total, 500, exhausted=True)
    assert result['complete'] is False


@pytest.mark.parametrize('code', ['worker_error', 'invalid_url', 'unknown_private'])
def test_known_and_unknown_worker_errors_mask_private_message(client, monkeypatch, code):
    async def fail(payload): return {'ok': False, 'error': {'code': code, 'status': 502, 'message': 'PRIVATE-TOKEN'}}
    monkeypatch.setattr(api, 'run_worker', fail)
    response = client.post('/v1/parse', json=PAYLOAD, headers=AUTH)
    assert response.status_code == 502 and 'PRIVATE-TOKEN' not in response.text


@pytest.mark.parametrize('status,code', [(401, 'relay_auth'), (429, 'relay_busy'), (502, 'relay_upstream'), (503, 'relay_unavailable')])
def test_relay_failure_distinguishes_hop_without_leaking_body(status, code):
    transport = RelayTransport('http://127.0.0.1:8797', 'a' * 64)
    transport.client.close()
    transport.client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(status, text='PRIVATE-TOKEN')))
    try:
        with pytest.raises(p.ParseError) as error: transport.get('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M')
        assert error.value.code == code and 'PRIVATE-TOKEN' not in str(error.value)
    finally: transport.close()


@pytest.mark.parametrize('status,code', [(429, 'upstream_rate_limited'), (403, 'upstream_blocked'), (404, 'playlist_not_found'), (503, 'upstream_error')])
def test_relay_preserves_upstream_category_for_library_wrapped_failure(monkeypatch, status, code):
    monkeypatch.setattr(p.time, 'sleep', lambda _: None)
    transport = RelayTransport('http://127.0.0.1:8797', 'a' * 64)
    transport.client.close()
    transport.client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, headers={'X-Spotify-Status': str(status)}, text='PRIVATE-TOKEN')))
    try:
        response = transport.get('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M')
        assert response.status_code == status and transport.last_error.code == code
        assert 'PRIVATE-TOKEN' not in str(transport.last_error)
    finally: transport.close()
