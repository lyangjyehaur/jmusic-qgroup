FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64
ARG SOURCE_COMMIT
LABEL org.opencontainers.image.source="https://git.dan.tw/dan/jmusic-qgroup" \
      org.opencontainers.image.revision="${SOURCE_COMMIT}"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 SOURCE_COMMIT=${SOURCE_COMMIT}
WORKDIR /app
COPY deploy/playlist_parser/requirements.lock /app/requirements.lock
RUN pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.lock
COPY deploy/playlist_parser /app/playlist_parser
USER 10001:10001
EXPOSE 8796
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8796/health',timeout=3)"
CMD ["python", "-m", "uvicorn", "playlist_parser.app:app", "--host", "0.0.0.0", "--port", "8796", "--workers", "1", "--limit-concurrency", "32", "--timeout-keep-alive", "5", "--no-access-log"]
