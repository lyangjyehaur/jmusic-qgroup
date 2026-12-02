"""Authenticated API with one active worker, bounded queue and memory cache."""
import asyncio
import hmac
import json
import os
import sys
import time
from collections import OrderedDict
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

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
    if request.url.path != "/health":
        supplied = request.headers.get("authorization", "")
        if not TOKEN or not hmac.compare_digest(supplied.encode(), ("Bearer " + TOKEN).encode()):
            return JSONResponse({"error": {"code": "unauthorized", "message": "需要服務授權。"}}, status_code=401)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/health")
async def health():
    return {"ok": True, "sourceCommit": VERSION, "active": active, "waiting": waiting,
            "cacheEntries": len(cache), "cacheBytes": cache_bytes, "database": False, "browser": False}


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
    cache[key] = (time.monotonic() + CACHE_TTL, encoded)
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
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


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
    key = (url, limit)
    saved = cache_get(key)
    if saved is not None:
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
            return dict(saved, cached=True)
        result = await run_worker(payload)
        if not result.get("ok"):
            error = result.get("error", {})
            raise HTTPException(error.get("status", 502), {"code": error.get("code", "upstream_error"),
                                                          "message": error.get("message", "解析失敗。")})
        value = result["data"]
        cache_put(key, value)
        return dict(value, cached=False)
    finally:
        gate.release()
