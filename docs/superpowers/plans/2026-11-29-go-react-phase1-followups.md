# フェーズ 1 申し送り(Go + React リプレイス)

フェーズ 1(土台 + 居住者・セッション)の実装中に、レビューで見つかったものの後回しにした項目。後続フェーズの計画を書くときに参照する。

## マージ前に確認すること

- **実機スモーク(未実施)**: `mise run up` で依存を起動し、`mise run server` と `mise run web` を動かす。そのうえで、ブラウザでサインイン → オンボーディング(表示名)→ ホーム → リロード → ログアウトを確認する。トークン更新(期限切れ後の再訪)も、このときに確認する。
- **既存の Zitadel アプリの更新**: `docker/zitadel-init.sh` を再実行すると、既存アプリに refresh token の grant が追加される。OIDC 設定は丸ごと置き換わるので、コンソールで手動変更した項目は元に戻る。
- **脆弱性スキャン**: `security.yml`(osv-scanner)が新しく `web/package-lock.json` と `server/go.sum` を対象にする。CI の初回実行で結果を確認する。

- **SCA の既知の失敗**: `kotlin-js-store/yarn.lock` の 27 件(Kotlin フロントのテスト・開発用ツール)で、main でも以前から落ちている。この PR では対応しない(ユーザ判断)。Kotlin を削除するフェーズ 6 で解消される。Go 側の 3 件は修正済み。

## フェーズ 2 で対応する(対応済み)

- (対応済み)`Tx.InTx` をネストすると、外側の tx に参加せず独立した tx を開く。サービス同士が呼び合うようになる前に、ctx 上の tx を再利用する形にする。
- (対応済み)DB 結合テストは、テストごとに Postgres コンテナを 1 つ起動している(遅い)。`TestMain` で共有するか、truncate 方式にする。

## フェーズ 6(本番切替)までに対応する

- Dockerfile の node 段で `.woff` フォントを削除し、CSS の `url()` を sed で消している。minifier の出力形式が変わると黙って効かなくなる。`web/src/main.tsx` の fontsource 取り込みを、必要なウェイトとサブセットに絞る方式に置き換える。
- CI にイメージサイズの予算チェックが無い。Go バイナリだけで約 38MB あり、上限 50MB までの余裕は約 8MB。`docker export` の実サイズで測るチェックを足す。
  - `docker image inspect` の値は、containerd ストアだと 63.6MB と出る。export 後の実サイズは 41.5MB。
- ベースイメージ(`node:26-alpine` / `golang:1.27-alpine`)のタグが浮動している。golangci-lint-action の lint バージョンも未固定。
- サインアウト時と 401 時に、oidc のユーザ情報が localStorage に残る。
- 自動サイレント更新と `getToken` 側の更新が同時に走ると、まれに refresh token が二重に使われる。その場合は /welcome に戻る(安全側)。
- 一時的なネットワーク障害で refresh に失敗した場合も、サインアウト扱いになる。

## 余裕があれば

- テストの追加:
  - 空 subject のトークン、Bearer 以外のスキーム
  - パストラバーサル、content-type
  - `alg: none` と JWS の JSON シリアライズ
  - null トークン、表示名の境界値(100 字 / 101 字)
  - callback・401・サインアウトの画面遷移
- 400 のメッセージにデコーダの生テキストが入る。
- `web/package.json` の build スクリプトが、ESM パッケージの中で `node -e "require(...)"` を使っている。
- `loadConfig` に実行時の検証が無い。TypeScript は peer 依存の都合で 5.9 に固定している。
- シャットダウン時に DB を閉じない。drain 中に 2 回目の SIGTERM を受けても無視する。
- テスト実行時にアクセスログが stdout に出る。
