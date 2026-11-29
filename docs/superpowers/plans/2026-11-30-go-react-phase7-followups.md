# フェーズ 7 申し送り(Go + React リプレイス)

フェーズ 7(本番切替の準備)の実装中に、後回しにした項目と、実機で確認できなかった項目。

## マージ前に確認すること

- **実機での通し確認(未実施)**: サインインに人手のログインが要るため、自動では行っていない。次の手順をユーザに依頼する。
  1. サインイン → 在庫画面が出る
  2. DevTools で localStorage の `oidc.user:*` の `expires_at` を現在 +30 秒(UNIX 秒)に書き換えて操作 → Network に token エンドポイントへの refresh が 1 回出て、操作が成功する
  3. DevTools の Network を Offline にして操作 → サインアウトされずエラー表示になる。Online に戻して再操作すると成功する
  4. 設定からサインアウト → localStorage から `oidc.user:*` が消える
- **自動検証の結果**: `npm test`(315 件)/ `npm run lint` / `npm run build` / `docker build`(arm64・amd64)/ actionlint はすべて成功。server は変更していない。

## 測ったもの

- イメージの実サイズ(`docker export`): amd64 47,061,504 バイト(変更前と同じ。フォントの削り方を変えただけで中身は同じ)。CI の上限は 55,000,000 バイト(ユーザ決定)。設計書の目安 50MB は目安のまま。
- フォント: woff2 378 個 / `@font-face` 378 個 / woff 0 個(変更前と同じ範囲)。

## 計画から変えたこと

- 計画に無かった `docs/specs/session.md` の UC-5・トークンの扱い・後続項目を、実装に合わせて書き換えた(自動サイレント更新の記述が古くなるため)。
- 期限の 60 秒前に入ったが refresh token が無く、まだ失効していない場合は、今のトークンを返す(計画では未指定)。

## 後続で対応する(対象外として残したもの)

- web の `features/shopping/shopping.ts` の `shortageOf` をサーバ計算に置き換える(フェーズ 6 から継続)。
- `api/openapi.yaml` の `unarchiveProduct` が `409` を定義しているが、実装は返さない(フェーズ 6 から継続)。
- 数量の上限と int32 での集計(4a から継続)。
- 複数タブが同じ refresh token を同時に使う競合(タブ間の排他は持たない。拒否された側は /welcome に戻る)。
- `signOut().then(...)` に `catch` が無い(session.md の後続項目)。
- 本番の環境変数・運用手順はリポジトリに無い(home-lab 側で管理)。
