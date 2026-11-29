# フェーズ 6 申し送り(Go + React リプレイス)

フェーズ 6(Kotlin の削除と規約・仕様書の書き換え)の実装中に、レビューで見つかったものの後回しにした項目と、実機で確認できなかった項目。後続フェーズの計画を書くときに参照する。

## マージ前に確認すること

- **実機での通し確認(未実施)**: フェーズ 1〜5 から引き続き、サインインに人手のログインが要るため自動では行っていない。
- **自動検証の結果**: 次はすべて成功した。
  - `go vet ./...` / `go test ./...` / `golangci-lint run`
  - `npm run lint` / `npm test` / `npm run build`
  - `docker build`
  - actionlint(Task 1)
- **SCA の既知の失敗**: `kotlin-js-store/yarn.lock` 由来の失敗は、Kotlin を削除したことで解消される見込み。CI で確認する。

## 計画から変えたこと

- `docs/superpowers/ui-mock/stock-home-pantry-orange.html` は、計画では削除の指定だったが残した。go-react の UI フェーズの成果物だったため。
- `.claude/rules` の不変更新の規約は、計画の表(コンストラクタで新しい値を作る)ではなく、実コードに合わせた。値レシーバでコピーを書き換えて返し、スライスは `slices.Clone` する形。Go の値セマンティクスでは自然で、不変条件はドメインメソッド経由で守られるという判断。Kotlin 版の「`.copy()` 禁止」を緩めた形なので、ユーザが違うと思えば rules の 1 節を書き換える。
- docker / compose / garage-init のコメントに残っていた `application.yaml` への言及も直した。

## 後続で対応する

- web の `features/shopping/shopping.ts` の `shortageOf` が、不足数を TS で計算している。設計書 §6.5 の「派生値はサーバで計算する」に反する。サーバが返す形に置き換える。
- `api/openapi.yaml` の `unarchiveProduct` が `409` を定義しているが、実装は返さない。
- 数量の上限と int32 での集計(4a 申し送りから継続。inventory.md の要確認)。
- `.gitleaksignore` に、削除済みファイルの fingerprint が残っている。意図したもの。
- ユーザの Claude の memory に、Kotlin 時代の記述が残っている(リポジトリの外)。
- 計画の最終確認の grep(`gradle|kotlin|exposed|ktor|kotlinx|@Rpc`)で唯一ヒットする `server/internal/infra/storage/s3_test.go` の `ExposedPorts` は、testcontainers のフィールド名で無関係。

## フェーズ 7(本番切替の準備)に回す

**フェーズ 7 で 6 項目とも対応済み**(計画 `2026-11-30-go-react-phase7-release-prep.md`、申し送り `2026-11-30-go-react-phase7-followups.md`)。

phase1 申し送り(`2026-11-29-go-react-phase1-followups.md`)の「フェーズ 6(本番切替)までに対応する」6 項目。フェーズ 6 の範囲を Kotlin の削除と書き換えに絞ったため、フェーズ 7 に回す。

- Dockerfile の node 段でフォントの削除と CSS の `url()` の sed 削除をしている。minifier の出力形式が変わると黙って効かなくなる。必要なウェイトとサブセットに絞る方式に置き換える。
- CI にイメージサイズの予算チェックが無い。`docker export` の実サイズで測るチェックを足す。
- ベースイメージ(`node:26-alpine` / `golang:1.27-alpine`)のタグが浮動している。golangci-lint-action の lint バージョンも未固定。
- oidc のユーザ情報が localStorage に残る。フェーズ 6 の Task 5 で調べたところ、サインアウト時は `removeUser` で消える(`web/src/app/auth.ts`)。残るのは 401 のときだけ。
- 自動サイレント更新と `getToken` 側の更新が同時に走ると、まれに refresh token が二重に使われる。その場合は /welcome に戻る(安全側)。
- 一時的なネットワーク障害で refresh に失敗した場合も、サインアウト扱いになる。
