# 本番用のイメージ。`--target app` と `--target migrate` の2つを作る。
FROM node:24-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

# マイグレーション用。app を入れ替える前に1回だけ動かす。
FROM deps AS migrate
ARG COMMIT_SHA=""
LABEL org.opencontainers.image.source="https://github.com/Asura146/shimameguri" \
      org.opencontainers.image.revision="$COMMIT_SHA"
ENV NODE_ENV=production
COPY drizzle.config.ts ./
COPY drizzle ./drizzle
USER node
CMD ["node_modules/.bin/drizzle-kit", "migrate"]

FROM base AS app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# 値が毎回変わるので、上の層を使い回せるよう最後に置く。
ARG COMMIT_SHA=""
LABEL org.opencontainers.image.source="https://github.com/Asura146/shimameguri" \
      org.opencontainers.image.revision="$COMMIT_SHA"
ENV COMMIT_SHA=$COMMIT_SHA
USER node
EXPOSE 3000
CMD ["node", "server.js"]
