# syntax=docker/dockerfile:1
# Rehearsal and approved-source contexts are produced by prepare-image.ts.
FROM node:22.22.3-bookworm-slim AS build
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.rebuild.json ./
COPY apps/ ./apps/
COPY packages/ ./packages/
COPY tools/rebuild/build-api.mjs ./tools/rebuild/build-api.mjs
COPY tools/rebuild/build-bot-dispatch.mjs ./tools/rebuild/build-bot-dispatch.mjs
COPY tools/rebuild/build-kimi-button-links.mjs tools/rebuild/scope-kimi-css.mjs tools/rebuild/split-page-css.mjs ./tools/rebuild/
COPY tools/rebuild/build-http-contracts.ts ./tools/rebuild/build-http-contracts.ts
COPY tools/rebuild/build-browser-http.ts ./tools/rebuild/build-browser-http.ts
COPY tools/rebuild/http-openapi.ts tools/rebuild/http-access.ts tools/rebuild/http-original-path-injection.ts ./tools/rebuild/
COPY tools/rebuild/schemas/openapi-3.1.json tools/rebuild/schemas/http-access-review.json ./tools/rebuild/schemas/
COPY tools/rebuild/build-analytics-manifest.ts ./tools/rebuild/build-analytics-manifest.ts
COPY tools/rebuild/build-error-displays.ts ./tools/rebuild/build-error-displays.ts
# Keep verified package downloads across retries; native outputs stay in this build.
# Use the headers shipped with this exact Node base for native module builds.
RUN --mount=type=cache,id=qgroup-npm-downloads,target=/root/.npm,sharing=locked npm_config_nodedir=/usr/local npm_config_fetch_timeout=30000 npm_config_fetch_retries=4 npm ci --no-audit --no-fund
RUN --mount=type=cache,id=qgroup-npm-downloads,target=/root/.npm,sharing=locked npm run build:rebuild && npm prune --omit=dev --no-audit --no-fund

FROM node:22.22.3-bookworm-slim
ARG QGROUP_UID=994
ARG QGROUP_GID=992
ARG QGROUP_COMMIT
LABEL org.opencontainers.image.title="qgroup-unified" org.opencontainers.image.revision="${QGROUP_COMMIT}"
ENV NODE_ENV=production QGROUP_BUILD_INFO=/app/release-source.json
RUN if ! test -x /usr/bin/flock; then apt-get update && apt-get install -y --no-install-recommends util-linux && rm -rf /var/lib/apt/lists/*; fi
RUN groupadd --gid "${QGROUP_GID}" qgroupsvc && useradd --uid "${QGROUP_UID}" --gid "${QGROUP_GID}" --no-create-home --shell /usr/sbin/nologin qgroupsvc && install -d -m 0700 -o qgroupsvc -g qgroupsvc /var/lib/qgroup /var/lib/qgroup-erasure /var/lib/qgroup-checkpoint
WORKDIR /app
COPY --from=build /build/node_modules/ ./node_modules/
COPY --from=build /build/.rebuild-dist/ ./.rebuild-dist/
RUN chmod -R a+rX ./.rebuild-dist/
COPY --chmod=0444 release-source.json ./release-source.json
RUN ["node", "-e", "const s=JSON.parse(require('fs').readFileSync('/app/release-source.json'));if(!/^[a-f0-9]{40}$/.test(process.env.QGROUP_COMMIT||'')||s.commit!==process.env.QGROUP_COMMIT)throw Error('Image label and archived source must agree')"]
USER qgroupsvc
EXPOSE 8791
CMD ["node", ".rebuild-dist/api/start.mjs"]
