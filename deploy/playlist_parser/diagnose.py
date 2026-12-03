"""Read authenticated local diagnostics without printing service credentials."""
import json
import os
import sys
import urllib.error
import urllib.request


def main():
    if len(sys.argv) != 1:
        raise SystemExit("Usage: python -m playlist_parser.diagnose")
    token = os.environ.get("PLAYLIST_PARSER_TOKEN", "")
    if len(token) < 32:
        raise SystemExit("Parser service credential is missing; check parser.env locally.")
    request = urllib.request.Request("http://127.0.0.1:8796/v1/diagnostics",
                                     headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            value = json.loads(response.read(256 * 1024))
    except urllib.error.HTTPError as error:
        raise SystemExit("Local parser diagnostics HTTP " + str(error.code)) from None
    except (OSError, ValueError):
        raise SystemExit("Local parser diagnostics unavailable; check container health and logs.") from None
    print(json.dumps(value, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
