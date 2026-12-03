"""Authenticated API with one active worker, bounded queue and memory cache."""
import asyncio
import hmac
import json
import os
import sys
import time
import uuid
from collections import OrderedDict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from .errors import MESSAGES

LOCAL_MESSAGES = {
    "unauthorized": "需要服務授權。", "queue_full": "解析排隊已滿，請稍後重試。",
    "queue_timeout": "解析排隊逾時，請稍後重試。", "parse_timeout": "解析逾時，請稍後重試。",
    "worker_error": "解析程序暫時無法完成，請稍後重試。", "invalid_request": "請提供歌單網址與 1–2000 的歌曲數量上限。",
    "request_timeout": "請求傳送逾時。", "request_too_large": "請求超過大小限制。", "invalid_content_type": "請使用 JSON。",
    "invalid_url": "請核對支援的公開歌單連結。", "invalid_playlist": "請核對公開歌單網址。",
    "unsupported_share_link": "無法識別分享連結，請使用完整歌單網址。", "too_many_redirects": "分享連結重新導向過多，請使用完整歌單網址。",
    "invalid_limit": "歌曲數量上限須為 1–2000。",
}

SAFE_CODES = set(MESSAGES) | {"unauthorized", "queue_full", "queue_timeout", "parse_timeout", "worker_error",
                             "invalid_request", "request_timeout", "request_too_large", "invalid_content_type",
                             "invalid_url", "invalid_playlist", "unsupported_share_link", "too_many_redirects", "invalid_limit"}

VERSION = os.environ.get("SOURCE_COMMIT", "development")
TOKEN = os.environ.get("PLAYLIST_PARSER_TOKEN", "")
DEADLINE = 75
QUEUE_WAIT = 30
CACHE_TTL = 900
CACHE_MAX_BYTES = 8 * 1024 * 1024
MAX_BODY = 4096
BODY_TIMEOUT = 5
MAX_QUEUE = 8
active = 0
waiting = 0
cache_bytes = 0
cache = OrderedDict()
gate = asyncio.Semaphore(1)
workers = set()
started_at = time.monotonic()
metrics = {}
recent_failures = deque(maxlen=20)


def record_parse(request, response, started):
    platform = getattr(request.state, "platform", "unknown")
    code = getattr(request.state, "outcome", "unauthorized" if response.status_code == 401 else "worker_error")
    elapsed = round((time.monotonic() - started) * 1000)
    cached = getattr(request.state, "cached", False)
    row = metrics.setdefault(platform, {"requests": 0, "successes": 0, "partial": 0, "failures": 0,
                                       "cacheHits": 0, "fallbacks": 0, "freshRequests": 0, "durationMs": 0, "maxDurationMs": 0})
    row["requests"] += 1
    row["successes" if response.status_code == 200 else "failures"] += 1
    if code == "partial":
        row["partial"] += 1
    if cached:
        row["cacheHits"] += 1
    else:
        row["freshRequests"] += 1
        row["durationMs"] += elapsed
        row["maxDurationMs"] = max(row["maxDurationMs"], elapsed)
    event = {"event": "playlist_parse", "requestId": request.state.diagnostic_id,
             "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "platform": platform,
             "status": response.status_code, "outcome": code, "durationMs": elapsed, "cached": cached}
    method = getattr(request.state, "method", None)
    if method in {"http", "spotify-scraper", "apple-web-fallback"}:
        event["method"] = method
    if method == "apple-web-fallback":
        row["fallbacks"] += 1
        row["lastFallbackAt"] = event["at"]
    primary = getattr(request.state, "primary_error", None)
    if primary in {"upstream_error", "upstream_blocked", "upstream_changed", "upstream_connection", "upstream_timeout"}:
        event["primaryError"] = primary
    if response.status_code != 200:
        recent_failures.append(event)
        row["lastFailure"] = event
    print(json.dumps(event, separators=(",", ":")), flush=True)


@asynccontextmanager
async def lifespan(app):
    if len(TOKEN) < 32:
        raise RuntimeError("PLAYLIST_PARSER_TOKEN must contain at least 32 characters")
    yield
    for worker in tuple(workers):
        if worker.returncode is None:
            worker.kill()
            await worker.wait()


app = FastAPI(title="Playlist parser", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def authenticate(request, call_next):
    started = time.monotonic()
    incoming = request.headers.get("x-playlist-diagnostic-id", "")
    try:
        ident = uuid.UUID(incoming)
        valid = ident.version == 4 and str(ident) == incoming
    except ValueError:
        valid = False
    request.state.diagnostic_id = incoming if valid else str(uuid.uuid4())
    if request.url.path != "/health":
        supplied = request.headers.get("authorization", "")
        if not TOKEN or not hmac.compare_digest(supplied.encode(), ("Bearer " + TOKEN).encode()):
            response = JSONResponse({"error": {"code": "unauthorized", "message": "需要服務授權。"}}, status_code=401)
            if request.url.path == "/v1/parse":
                response.headers["X-Playlist-Diagnostic-Id"] = request.state.diagnostic_id
                record_parse(request, response, started)
            response.headers["Cache-Control"] = "no-store"
            response.headers["X-Content-Type-Options"] = "nosniff"
            return response
    try:
        response = await call_next(request)
    except Exception:
        response = JSONResponse({"error": {"code": "worker_error", "message": "解析程序暫時無法完成，請稍後重試。"}}, status_code=502)
    if request.url.path == "/v1/parse":
        response.headers["X-Playlist-Diagnostic-Id"] = request.state.diagnostic_id
        record_parse(request, response, started)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/health")
async def health():
    return {"ok": True, "sourceCommit": VERSION, "active": active, "waiting": waiting,
            "cacheEntries": len(cache), "cacheBytes": cache_bytes, "database": False, "browser": False,
            "uptimeSeconds": int(time.monotonic() - started_at)}


@app.get("/v1/diagnostics")
async def diagnostics():
    return {"sourceCommit": VERSION, "uptimeSeconds": int(time.monotonic() - started_at),
            "sinceRestart": True, "active": active, "waiting": waiting,
            "platforms": {key: dict(value, averageFreshMs=round(value["durationMs"] / max(1, value["freshRequests"])))
                          for key, value in metrics.items()}, "recentFailures": list(recent_failures)}


@app.get("/v1/platforms")
async def platforms():
    return {"platforms": ["netease", "qqmusic", "spotify", "apple"], "maxTracks": 2000,
            "defaultLimit": 500, "publicOnly": True, "timeoutSeconds": DEADLINE}


def cache_get(key):
    global cache_bytes
    now = time.monotonic()
    for old_key in list(cache):
        expires, value = cache[old_key]
        if expires <= now:
            cache_bytes -= len(value)
            del cache[old_key]
    if key in cache:
        cache.move_to_end(key)
        return json.loads(cache[key][1])
    return None


def cache_put(key, value):
    global cache_bytes
    encoded = json.dumps(value, ensure_ascii=False).encode()
    if len(encoded) > CACHE_MAX_BYTES:
        return
    if key in cache:
        cache_bytes -= len(cache.pop(key)[1])
    while cache and (cache_bytes + len(encoded) > CACHE_MAX_BYTES or len(cache) >= 128):
        cache_bytes -= len(cache.popitem(last=False)[1][1])
    ttl = CACHE_TTL if value.get("complete") and value.get("method") != "apple-web-fallback" else 60
    cache[key] = (time.monotonic() + ttl, encoded)
    cache_bytes += len(encoded)


async def run_worker(payload):
    global active
    worker = await asyncio.create_subprocess_exec(sys.executable, "-m", "playlist_parser.worker",
                                                 stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                                                 stderr=asyncio.subprocess.DEVNULL,
                                                 env={k: v for k, v in os.environ.items() if k != "PLAYLIST_PARSER_TOKEN"})
    workers.add(worker)
    active += 1
    try:
        try:
            stdout, _ = await asyncio.wait_for(worker.communicate(json.dumps(payload).encode()), DEADLINE)
        except asyncio.TimeoutError:
            raise HTTPException(504, {"code": "parse_timeout", "message": "解析逾時，請稍後重試。"}) from None
        if worker.returncode or len(stdout) > 4 * 1024 * 1024:
            raise HTTPException(502, {"code": "worker_error", "message": "解析程序未完成。"})
        try:
            return json.loads(stdout)
        except ValueError:
            raise HTTPException(502, {"code": "worker_error", "message": "解析程序回應無效。"}) from None
    finally:
        if worker.returncode is None:
            worker.kill()
            await worker.wait()
        active -= 1
        workers.discard(worker)


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    code = exc.detail.get("code") if isinstance(exc.detail, dict) else None
    request.state.outcome = code if code in SAFE_CODES else "worker_error"
    if code not in SAFE_CODES:
        return JSONResponse({"error": {"code": "worker_error", "message": "解析程序暫時無法完成，請稍後重試。"}}, status_code=502)
    return JSONResponse({"error": {"code": code, "message": MESSAGES.get(code, LOCAL_MESSAGES.get(code))}}, status_code=exc.status_code)


@app.post("/v1/parse")
async def parse_playlist(request: Request):
    global waiting
    if request.headers.get("content-type", "").split(";")[0] != "application/json":
        raise HTTPException(415, {"code": "invalid_content_type", "message": "請使用 JSON。"})
    async def read_body():
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > MAX_BODY:
                raise HTTPException(413, {"code": "request_too_large", "message": "請求超過大小限制。"})
        return body
    try:
        body = await asyncio.wait_for(read_body(), BODY_TIMEOUT)
    except asyncio.TimeoutError:
        raise HTTPException(408, {"code": "request_timeout", "message": "請求傳送逾時。"}) from None
    try:
        payload = json.loads(body)
        if not isinstance(payload, dict) or set(payload) - {"url", "limit"}:
            raise ValueError()
        url, limit = payload["url"], payload.get("limit", 500)
        if not isinstance(url, str) or len(url) > 2048 or type(limit) is not int or not 1 <= limit <= 2000:
            raise ValueError()
        from .providers import check_url
        check_url(url)
    except (ValueError, KeyError, TypeError):
        raise HTTPException(422, {"code": "invalid_request", "message": "請提供歌單網址與 1–2000 的歌曲數量上限。"}) from None
    except Exception as exc:
        from .providers import ParseError
        if isinstance(exc, ParseError):
            raise HTTPException(exc.status, {"code": exc.code, "message": exc.message}) from None
        raise
    payload = {"url": url, "limit": limit}
    from .providers import parse_ref
    try:
        ref = parse_ref(url)
        request.state.platform = ref.platform
        key = (ref.url, limit)
    except Exception:
        # Short URLs need a worker to resolve them; never fetch in the API loop.
        key = (url, limit)
    saved = cache_get(key)
    if saved is not None:
        request.state.platform = saved.get("platform", getattr(request.state, "platform", "unknown"))
        request.state.cached = True
        request.state.outcome = "ok" if saved.get("complete") else "partial"
        request.state.method = saved.get("method")
        return dict(saved, cached=True)
    if waiting >= MAX_QUEUE:
        raise HTTPException(429, {"code": "queue_full", "message": "解析排隊已滿，請稍後重試。"})
    waiting += 1
    try:
        try:
            await asyncio.wait_for(gate.acquire(), QUEUE_WAIT)
        except asyncio.TimeoutError:
            raise HTTPException(429, {"code": "queue_timeout", "message": "解析排隊逾時，請稍後重試。"}) from None
    finally:
        waiting -= 1
    try:
        saved = cache_get(key)
        if saved is not None:
            request.state.cached = True
            request.state.outcome = "ok" if saved.get("complete") else "partial"
            request.state.method = saved.get("method")
            return dict(saved, cached=True)
        result = await run_worker(payload)
        if not result.get("ok"):
            error = result.get("error", {})
            raise HTTPException(error.get("status", 502), {"code": error.get("code", "upstream_error"),
                                                          "message": error.get("message", "解析失敗。")})
        value = result["data"]
        if value.get("platform") in {"netease", "qqmusic", "spotify", "apple"}:
            request.state.platform = value["platform"]
        request.state.outcome = "ok" if value.get("complete") else "partial"
        request.state.method = value.get("method")
        request.state.primary_error = value.get("fallbackReason")
        cache_put(key, value)
        return dict(value, cached=False)
    finally:
        gate.release()
