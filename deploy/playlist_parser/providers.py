"""Public metadata adapters; no account cookies, audio, or database access.

NetEase eapi framing is adapted from api-enhanced (MIT); Apple public
web-player bootstrap is adapted from apple-music-scraper (MIT). See NOTICE.
"""

import base64
import hashlib
import json
import os
import re
import time
from dataclasses import dataclass
from urllib.parse import parse_qs, urljoin, urlsplit

from curl_cffi import requests
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad
from .errors import ParseError

MAX_RESPONSE = 8 * 1024 * 1024
HOSTS = {
    "music.163.com", "y.music.163.com", "163cn.tv", "163cn.com",
    "y.qq.com", "c.y.qq.com", "i.y.qq.com", "url.cn", "u.y.qq.com",
    "open.spotify.com", "spotify.link",
    "music.apple.com", "geo.music.apple.com",
}
SHORT_HOSTS = {"163cn.tv", "163cn.com", "url.cn", "u.y.qq.com", "spotify.link", "geo.music.apple.com"}


@dataclass(frozen=True)
class PlaylistRef:
    platform: str
    id: str
    url: str
    country: str = "us"


def check_url(url):
    try:
        parts = urlsplit(url)
        if (parts.scheme != "https" or parts.hostname not in HOSTS or parts.username
                or parts.password or parts.port not in (None, 443)):
            raise ValueError()
        if len(url) > 2048 or any(ord(c) < 32 for c in url):
            raise ValueError()
        return parts
    except (ValueError, TypeError):
        raise ParseError("invalid_url", "請提供支援平台的 HTTPS 歌單連結。") from None


def parse_ref(url):
    p = check_url(url)
    path = p.path
    query = parse_qs(p.query)
    if p.fragment:
        fragment = urlsplit(p.fragment.lstrip("!"))
        if fragment.path:
            path = fragment.path
        query.update(parse_qs(fragment.query))
    if p.hostname in {"music.163.com", "y.music.163.com"}:
        ident = (query.get("id") or [""])[0]
        if "playlist" in path and re.fullmatch(r"[1-9][0-9]{0,19}", ident):
            return PlaylistRef("netease", ident, f"https://music.163.com/playlist?id={ident}")
    elif p.hostname in {"y.qq.com", "c.y.qq.com", "i.y.qq.com"}:
        match = re.search(r"/(?:playlist|playsquare)/(\d+)(?:\.html)?(?:/|$)", path)
        ident = match[1] if match else (query.get("id") or query.get("disstid") or [""])[0]
        if (any(kind in path for kind in ("playlist", "playsquare", "songlist", "taoge"))) and re.fullmatch(r"[1-9][0-9]{0,19}", ident):
            return PlaylistRef("qqmusic", ident, f"https://y.qq.com/n/ryqq/playlist/{ident}")
    elif p.hostname == "open.spotify.com":
        match = re.fullmatch(r"/(?:intl-[a-z]{2}/)?playlist/([A-Za-z0-9]{22})/?", path)
        if match:
            return PlaylistRef("spotify", match[1], f"https://open.spotify.com/playlist/{match[1]}")
    elif p.hostname == "music.apple.com":
        match = re.fullmatch(r"/([a-z]{2})/playlist/(?:[^/]+/)?(pl\.[A-Za-z0-9.-]+)/?", path)
        if match:
            return PlaylistRef("apple", match[2], f"https://music.apple.com/{match[1]}/playlist/{match[2]}", match[1])
    raise ParseError("invalid_playlist", "此連結不是支援的公開歌單。")


def request(session, method, url, *, allow_not_found=False, **kwargs):
    # All calls are metadata reads, including the NetEase eapi POST. Retry at
    # most once for transient transport/5xx failures, never for a login barrier.
    for attempt in range(2):
        response = None
        try:
            response = session.request(method, url, timeout=(5, 12), allow_redirects=False,
                                       stream=True, **kwargs)
            body = bytearray()
            for chunk in response.iter_content():
                body.extend(chunk)
                if len(body) > MAX_RESPONSE:
                    raise ParseError("upstream_too_large", status=502)
            status = response.status_code
            if status == 429:
                raise ParseError("upstream_rate_limited", status=502)
            if status in {401, 403}:
                raise ParseError("upstream_blocked", status=502)
            if status == 404 and not allow_not_found:
                raise ParseError("playlist_not_found", status=404)
            if status >= 400 and not (status == 404 and allow_not_found):
                if status < 500:
                    raise ParseError("upstream_changed", status=502)
                raise ParseError("upstream_error", status=502)
            return status, dict(response.headers), bytes(body)
        except requests.exceptions.Timeout:
            error = ParseError("upstream_timeout", status=504)
        except requests.exceptions.RequestException:
            error = ParseError("upstream_connection", status=502)
        except ParseError as exc:
            if exc.code != "upstream_error":
                raise
            error = exc
        finally:
            if response is not None:
                response.close()
        if attempt:
            raise error from None
        time.sleep(0.4)


def json_request(session, method, url, **kwargs):
    _, _, body = request(session, method, url, **kwargs)
    try:
        return json.loads(body)
    except (ValueError, UnicodeError):
        raise ParseError("upstream_changed", "平台回應格式改變，暫時無法解析。", 502) from None


def resolve(url, session):
    for _ in range(4):
        p = check_url(url)
        if p.hostname not in SHORT_HOSTS:
            return parse_ref(url)
        status, headers, _ = request(session, "GET", url)
        location = next((v for k, v in headers.items() if k.lower() == "location"), None)
        if status not in {301, 302, 303, 307, 308} or not location:
            raise ParseError("unsupported_share_link", "短連結無法還原，請改貼完整歌單網址。")
        url = urljoin(url, location)
        check_url(url)
    raise ParseError("too_many_redirects", "短連結重新導向次數過多。")


def song(ident, name, artists, *, album="", url="", artwork="", duration_ms=None, available=True):
    return {"id": str(ident), "name": str(name or ""),
            "artists": [str(a) for a in artists if a], "album": str(album or ""),
            "url": url, "artwork": artwork, "durationMs": duration_ms, "available": available}


def finish(ref, name, tracks, total, limit, *, exhausted=None, artwork="", method="http"):
    try:
        total = int(total) if total is not None and not isinstance(total, bool) else None
        if total is not None and total < 0:
            total = None
    except (ValueError, TypeError):
        total = None
    tracks = tracks[:limit]
    complete = exhausted is not False and total is not None and len(tracks) == total
    if any(not t["name"] or not t["available"] for t in tracks):
        complete = False
    warnings = []
    if not complete:
        warnings.append("僅取得部分歌曲；平台限制、不可用歌曲或數量上限可能造成缺漏。")
    if any(not t["available"] or not t["name"] for t in tracks):
        warnings.append("部分歌曲未能取得完整資料。")
    return {"platform": ref.platform, "playlistId": ref.id, "url": ref.url,
            "name": str(name or ""), "artwork": artwork, "total": total,
            "returned": len(tracks), "complete": bool(complete), "limit": limit,
            "tracks": tracks, "warnings": warnings, "method": method,
            "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}


def netease_call(session, path, data):
    data = dict(data, header={"os": "pc", "appver": "3.1.3", "e_r": False}, e_r=False)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    digest = hashlib.md5(f"nobody{path}use{text}md5forencrypt".encode()).hexdigest()
    framed = f"{path}-36cd479b6b5-{text}-36cd479b6b5-{digest}".encode()
    encrypted = AES.new(b"e82ckenh8dichen8", AES.MODE_ECB).encrypt(pad(framed, 16)).hex().upper()
    body = json_request(session, "POST", "https://interface.music.163.com/eapi/" + path[5:],
                        data={"params": encrypted}, headers={"Referer": "https://music.163.com/"})
    if body.get("code") != 200:
        raise ParseError("upstream_blocked", "網易雲歌單未公開或平台暫時限制讀取。", 502)
    return body


def netease(ref, limit, session):
    playlist = netease_call(session, "/api/v6/playlist/detail", {"id": ref.id, "n": 100000, "s": 0}).get("playlist")
    if not playlist:
        raise ParseError("playlist_not_found", "歌單不存在或未公開。", 404)
    ids = [str(t["id"]) for t in playlist.get("trackIds", [])][:limit]
    records = {str(t["id"]): t for t in playlist.get("tracks", [])}
    missing = [ident for ident in ids if ident not in records]
    for start in range(0, len(missing), 200):
        chunk = missing[start:start + 200]
        response = netease_call(session, "/api/v3/song/detail", {"c": json.dumps([{"id": int(i)} for i in chunk])})
        records.update({str(t["id"]): t for t in response.get("songs", [])})
    tracks = []
    for ident in ids:
        t = records.get(ident, {})
        al = t.get("al") or {}
        tracks.append(song(ident, t.get("name"), [a.get("name") for a in t.get("ar", [])],
                           album=al.get("name"), artwork=al.get("picUrl") or "",
                           url=f"https://music.163.com/song?id={ident}", duration_ms=t.get("dt"), available=bool(t)))
    total = playlist.get("trackCount")
    return finish(ref, playlist.get("name"), tracks, total, limit, artwork=playlist.get("coverImgUrl") or "")


def qqmusic(ref, limit, session):
    # Public web API protocol; no account or write API is exposed.
    data = json_request(session, "GET", "https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg",
                        params={"type": 1, "utf8": 1, "disstid": ref.id, "loginUin": 0, "format": "json"},
                        headers={"Referer": "https://y.qq.com/"})
    if data.get("code") != 0 or not data.get("cdlist"):
        raise ParseError("upstream_blocked", "QQ 音樂歌單未公開或平台暫時限制讀取。", 502)
    playlist = data["cdlist"][0]
    tracks = []
    for t in playlist.get("songlist", [])[:limit]:
        mid = t.get("songmid") or t.get("mid") or str(t.get("songid") or t.get("id") or "")
        album = t.get("album") or {}
        tracks.append(song(mid, t.get("songname") or t.get("name"), [a.get("name") for a in t.get("singer", [])],
                           album=t.get("albumname") or album.get("name"),
                           url=f"https://y.qq.com/n/ryqq/songDetail/{mid}", duration_ms=int(t.get("interval", 0)) * 1000))
    return finish(ref, playlist.get("dissname"), tracks, playlist.get("total_song_num", playlist.get("songnum")),
                  limit, artwork=playlist.get("logo") or "")


def spotify(ref, limit, session):
    from spotify_scraper import SpotifyClient
    from .spotify_transport import RelayTransport
    endpoint = os.environ.get("SPOTIFY_RELAY_URL", "")
    transport = RelayTransport(endpoint, os.environ.get("SPOTIFY_RELAY_TOKEN", "")) if endpoint else None
    try:
        with SpotifyClient(transport=transport) as client:
            playlist = client.get_playlist(ref.id, max_tracks=limit)
    except Exception:
        if transport and transport.last_error:
            raise transport.last_error from None
        raise ParseError("upstream_error", status=502) from None
    finally:
        if transport:
            transport.close()
    tracks = []
    for entry in playlist.tracks:
        t = entry.track
        tracks.append(song(t.id, t.name, [a.name for a in t.artists], album=t.album.name if t.album else "",
                           url=t.url, artwork=t.images[0].url if t.images else "", duration_ms=t.duration_ms,
                           available=t.playable))
    return finish(ref, playlist.name, tracks, playlist.total_tracks, limit,
                  artwork=playlist.images[0].url if playlist.images else "", method="spotify-scraper")


def apple_token(session):
    url = "https://music.apple.com/us/404"
    for _ in range(4):
        status, headers, page = request(session, "GET", url, allow_not_found=True)
        if status not in {301, 302, 303, 307, 308}:
            break
        location = next((v for k, v in headers.items() if k.lower() == "location"), "")
        url = urljoin(url, location)
        if check_url(url).hostname != "music.apple.com":
            raise ParseError("upstream_changed", "Apple Music 重新導向格式改變。", 502)
    match = re.search(rb'src="(/assets/index~[^"<>]+\.js)"', page)
    if not match:
        raise ParseError("upstream_changed", "Apple Music 網頁格式改變，暫時無法解析。", 502)
    path = match[1].decode()
    if not re.fullmatch(r"/assets/[A-Za-z0-9~._-]+\.js", path):
        raise ParseError("upstream_changed", "Apple Music 網頁格式改變，暫時無法解析。", 502)
    _, _, bundle = request(session, "GET", "https://music.apple.com" + path)
    for token in re.findall(rb"eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}", bundle):
        try:
            payload = token.split(b".")[1]
            claims = json.loads(base64.urlsafe_b64decode(payload + b"=" * (-len(payload) % 4)))
            if claims.get("iss") == "AMPWebPlay" and claims.get("exp", 0) > time.time():
                return token.decode()
        except (ValueError, UnicodeError):
            continue
    raise ParseError("upstream_changed", "Apple Music 公開網頁授權格式改變，暫時無法解析。", 502)


def apple_api(ref, limit, session):
    headers = {"Authorization": "Bearer " + apple_token(session), "Origin": "https://music.apple.com",
               "Referer": "https://music.apple.com/"}
    base = f"/v1/catalog/{ref.country}/playlists/{ref.id}"
    body = json_request(session, "GET", "https://amp-api.music.apple.com" + base,
                        params={"include": "tracks", "extend": "trackCount"}, headers=headers)
    if not body.get("data"):
        raise ParseError("playlist_not_found", "歌單不存在或未公開。", 404)
    playlist = body["data"][0]
    attr = playlist.get("attributes") or {}
    block = playlist.get("relationships", {}).get("tracks", {})
    records = list(block.get("data", []))
    next_path = block.get("next")
    seen = set()
    while next_path and len(records) < limit:
        if next_path in seen or not next_path.startswith(base + "/tracks?"):
            raise ParseError("upstream_changed", "Apple Music 分頁格式改變，暫時無法解析。", 502)
        seen.add(next_path)
        page = json_request(session, "GET", "https://amp-api.music.apple.com" + next_path, headers=headers)
        if not page.get("data"):
            break
        records.extend(page["data"])
        next_path = page.get("next")
    tracks = []
    for t in records[:limit]:
        a = t.get("attributes") or {}
        tracks.append(song(t.get("id", ""), a.get("name"), [a.get("artistName")], album=a.get("albumName"),
                           url=a.get("url", ""), artwork=(a.get("artwork") or {}).get("url", "").replace("{w}", "300").replace("{h}", "300"),
                           duration_ms=a.get("durationInMillis"), available=bool(a.get("name"))))
    total = attr.get("trackCount")
    if total is None and not next_path:
        total = len(records)
    return finish(ref, attr.get("name"), tracks, total, limit, exhausted=not next_path and len(records) <= limit,
                  artwork=(attr.get("artwork") or {}).get("url", "").replace("{w}", "300").replace("{h}", "300"))


def apple_web(ref, limit, session):
    """Fallback reads only the exact playlist's server-rendered track section."""
    url = ref.url
    for attempt in range(4):
        status, headers, body = request(session, "GET", url)
        if status not in {301, 302, 303, 307, 308}:
            break
        location = next((v for k, v in headers.items() if k.lower() == "location"), "")
        try:
            target_url = urljoin(url, location)
            target = parse_ref(target_url)
        except ParseError:
            raise ParseError("upstream_blocked", status=502) from None
        if target.platform != "apple" or target.id != ref.id or target.country != ref.country:
            raise ParseError("upstream_blocked", status=502)
        url = target_url
    else:
        raise ParseError("upstream_changed", status=502)
    match = re.search(rb'<script\b[^>]*\bid\s*=\s*["\']serialized-server-data["\'][^>]*>(.*?)</script\s*>', body, re.S | re.I)
    if not match:
        raise ParseError("upstream_changed", status=502)
    try:
        entries = json.loads(match[1])["data"]
        pages = [entry.get("data") for entry in entries if isinstance(entry, dict)]
        selected = None
        for page in pages:
            if not isinstance(page, dict):
                continue
            try:
                canonical = parse_ref(page.get("canonicalURL", ""))
            except ParseError:
                continue
            if canonical.platform == "apple" and canonical.id == ref.id and canonical.country == ref.country:
                selected = page
                break
        if not selected:
            raise ParseError("playlist_not_found", status=404)
        sections = selected["sections"]
        def matches(descriptor):
            return isinstance(descriptor, dict) and descriptor.get("kind") == "playlist" and descriptor.get("identifiers", {}).get("storeAdamID") == ref.id
        header = next(item for section in sections if section.get("itemKind") == "containerDetailHeaderLockup"
                      for item in section.get("items", []) if matches(item.get("contentDescriptor")))
        rows = [item for section in sections if section.get("itemKind") == "trackLockup" and
                (section.get("id") == "track-list - " + ref.id or matches(section.get("containerContentDescriptor")))
                for item in section.get("items", [])]
        tracks = []
        for row in rows[:limit]:
            descriptor = row.get("contentDescriptor") or {}
            ident = descriptor.get("identifiers", {}).get("storeAdamID", "")
            valid = descriptor.get("kind") == "song" and bool(re.fullmatch(r"[0-9]{1,20}", str(ident))) and not row.get("isDisabled")
            tracks.append(song(ident, row.get("title") if valid else "", [row.get("artistName")],
                               duration_ms=row.get("duration"), available=valid))
        total = header.get("trackCount")
        # Unknown totals, disabled tracks and page-only subsets stay partial.
        result = finish(ref, header.get("title"), tracks, total, limit, method="apple-web-fallback")
        result["warnings"].insert(0, "Apple Music 曲目接口暫時無法讀取，已改用公開網頁資料；請核對歌曲數量。")
        return result
    except ParseError:
        raise
    except (ValueError, TypeError, KeyError, StopIteration, AttributeError):
        raise ParseError("upstream_changed", status=502) from None


def apple(ref, limit, session):
    try:
        return apple_api(ref, limit, session)
    except ParseError as primary:
        if primary.code in {"upstream_too_large", "playlist_not_found", "upstream_rate_limited"}:
            raise
        try:
            result = apple_web(ref, limit, session)
            result["fallbackReason"] = primary.code
            return result
        except ParseError:
            # Preserve the primary failure's actionable category.
            raise primary from None


def parse(url, limit=500):
    if type(limit) is not int or not 1 <= limit <= 2000:
        raise ParseError("invalid_limit", "歌曲數量上限須介於 1 到 2000。")
    with requests.Session(impersonate="chrome", trust_env=False) as session:
        ref = resolve(url, session)
        return {"netease": netease, "qqmusic": qqmusic, "spotify": spotify, "apple": apple}[ref.platform](ref, limit, session)
