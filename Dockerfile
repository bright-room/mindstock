# syntax=docker/dockerfile:1

# 1. SPA ビルド(出力先は /src/server/web/dist)
FROM node:26-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build
# フォントは woff2 のみ配信する(woff フォールバックを外し、バイナリ embed を約 11MB 削減。
# 現行ブラウザは全て woff2 対応。イメージ 50MB 未満の目標のため)
RUN rm -f /src/server/web/dist/assets/*.woff \
 && sed -i -E 's/,url\([^)]*\.woff\)format\("woff"\)//g' /src/server/web/dist/assets/*.css

# 2. Go ビルド(SPA を embed する)
FROM golang:1.27-alpine AS server
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
COPY --from=web /src/server/web/dist ./web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/mindstock ./cmd/mindstock

# 3. 実行イメージ
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /out/mindstock /mindstock
EXPOSE 8090
ENTRYPOINT ["/mindstock"]
