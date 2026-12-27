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

# 必要な部品だけを1つのファイルにまとめる。node_modules ごと入れると、
# 中身が同じでも更新のたびに数百MBを取り直すことになる。
FROM deps AS migrate-build
COPY src/server ./src/server
RUN node_modules/.bin/esbuild src/server/db/migrate.ts src/server/set-user.ts --bundle \
      --platform=node --target=node24 --external:pg-native \
      --entry-names=[name] --out-extension:.js=.cjs --outdir=dist

# マイグレーション用。app を入れ替える前に1回だけ動かす。アカウントを作るコマンドも入れておく。
FROM base AS migrate
ENV NODE_ENV=production
COPY --from=migrate-build /app/dist/ ./
COPY drizzle ./drizzle
ARG COMMIT_SHA=""
LABEL org.opencontainers.image.source="https://github.com/Asura146/shimameguri" \
      org.opencontainers.image.revision="$COMMIT_SHA"
USER node
CMD ["node", "migrate.cjs"]

FROM base AS app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# 画像の保存先。ボリュームは初めて使うときに、このフォルダの持ち主を引き継ぐ。
RUN mkdir /data && chown node:node /data
# 値が毎回変わるので、上の層を使い回せるよう最後に置く。
ARG COMMIT_SHA=""
LABEL org.opencontainers.image.source="https://github.com/Asura146/shimameguri" \
      org.opencontainers.image.revision="$COMMIT_SHA"
ENV COMMIT_SHA=$COMMIT_SHA
USER node
EXPOSE 3000
CMD ["node", "server.js"]
