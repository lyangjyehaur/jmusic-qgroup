"""One bounded parsing subprocess. Input/output contain metadata only."""
import json
import sys

from .providers import ParseError, parse


def main():
    try:
        payload = json.loads(sys.stdin.buffer.read(4097))
        result = parse(payload["url"], payload["limit"])
        response = {"ok": True, "data": result}
    except ParseError as exc:
        response = {"ok": False, "error": {"code": exc.code, "message": exc.message, "status": exc.status}}
    except Exception:
        response = {"ok": False, "error": {"code": "upstream_error", "message": "音樂平台暫時無法解析，請稍後重試。", "status": 502}}
    sys.stdout.write(json.dumps(response, ensure_ascii=False))


if __name__ == "__main__":
    main()
