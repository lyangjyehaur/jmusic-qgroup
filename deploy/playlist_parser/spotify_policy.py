"""Exact public playlist GET policy shared by the client and private relay."""
import json
import re
from urllib.parse import parse_qs, urlsplit

MAX_RESPONSE = 8 * 1024 * 1024
MAX_BODY = 12 * 1024


def validate_request(url, headers):
    if not isinstance(url, str) or len(url) > 4096 or any(ord(c) < 32 for c in url):
        raise ValueError("invalid URL")
    p = urlsplit(url)
    if p.scheme != "https" or p.netloc != p.hostname or p.fragment:
        raise ValueError("invalid origin")
    if not isinstance(headers, dict):
        raise ValueError("invalid headers")
    clean = {}
    for key, value in headers.items():
        if (not isinstance(key, str) or key.lower() not in {"authorization", "app-platform", "accept-language"}
                or not isinstance(value, str) or len(value) > 4096 or any(ord(c) < 32 for c in value)):
            raise ValueError("invalid header")
        if key.lower() in clean:
            raise ValueError("duplicate header")
        clean[key.lower()] = value
    if p.hostname == "open.spotify.com":
        if not re.fullmatch(r"/embed/playlist/[A-Za-z0-9]{22}", p.path) or p.query or "authorization" in clean:
            raise ValueError("invalid embed")
    elif p.hostname == "api-partner.spotify.com":
        q = parse_qs(p.query, strict_parsing=True)
        if p.path != "/pathfinder/v1/query" or set(q) != {"operationName", "variables", "extensions"}:
            raise ValueError("invalid operation")
        if any(len(v) != 1 for v in q.values()) or q["operationName"] != ["fetchPlaylist"]:
            raise ValueError("invalid operation")
        variables = json.loads(q["variables"][0])
        if not isinstance(variables, dict) or set(variables) != {"uri", "offset", "limit", "enableWatchFeedEntrypoint"}:
            raise ValueError("invalid variables")
        if (not isinstance(variables["uri"], str) or not re.fullmatch(r"spotify:playlist:[A-Za-z0-9]{22}", variables["uri"])
                or type(variables["offset"]) is not int or not 0 <= variables["offset"] <= 100000
                or type(variables["limit"]) is not int or not 1 <= variables["limit"] <= 100
                or variables["enableWatchFeedEntrypoint"] is not False):
            raise ValueError("invalid pagination")
        ext = json.loads(q["extensions"][0])
        if (not isinstance(ext, dict) or set(ext) != {"persistedQuery"}
                or not isinstance(ext["persistedQuery"], dict)
                or set(ext["persistedQuery"]) != {"version", "sha256Hash"}
                or type(ext["persistedQuery"]["version"]) is not int or ext["persistedQuery"]["version"] != 1
                or ext["persistedQuery"]["sha256Hash"] != "a65e12194ed5fc443a1cdebed5fabe33ca5b07b987185d63c72483867ad13cb4"):
            raise ValueError("invalid persisted query")
        if not re.fullmatch(r"Bearer [A-Za-z0-9._~-]+", clean.get("authorization", "")):
            raise ValueError("anonymous token required")
        clean["app-platform"] = "WebPlayer"
    else:
        raise ValueError("unsupported host")
    return clean
