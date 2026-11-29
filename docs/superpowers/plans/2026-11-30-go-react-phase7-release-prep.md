# フェーズ 7(本番切替の準備)実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** フェーズ 1 から持ち越した本番切替前の 6 項目(フォントの削り方・イメージサイズ予算・バージョン固定・認証の 3 件)を片付け、本番に出せる状態にする。

**Architecture:** フォントは Dockerfile の後処理をやめ、Vite のプラグインで `.woff` を元から出さず、出たらビルドを落とす。イメージサイズは CI の image ジョブで `docker export` の実サイズを測って上限で落とす。認証はトークン更新の経路を `getToken` の 1 本にまとめ、「IdP に拒否された」と「通信できなかった」を区別する。

**Tech Stack:** Vite 8(プラグイン API)、oidc-client-ts 3.5.0、GitHub Actions、Docker(distroless)、Renovate

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(§2 目標、§6.4 認証、§233 行目付近の IdP 前提)、持ち越し元 `docs/superpowers/plans/2026-11-29-go-react-phase6-followups.md` の「フェーズ 7 に回す」

## Global Constraints

- イメージサイズ予算の上限は **55,000,000 バイト**(amd64、`docker export` の実サイズ)。設計書の目安 50MB は目安のまま残す(ユーザ決定 2026-11-30)。測定時点の実サイズは amd64 47,061,504 バイト / arm64 43,887,104 バイト。
- フォントの読み込み方(文字範囲ごとに分割した `400.css` / `700.css` / `800.css` を使い、必要な分だけブラウザが取る)は変えない。ウェイトも 400/700/800 のまま。
- refresh が通信障害・タイムアウトで失敗したときはユーザ情報を残し、その API 呼び出しを通常の取得エラーとして失敗させる。新しい UI は作らない(ユーザ決定 2026-11-30)。
- ログアウトは IdP の end_session を呼ばない(設計書 §6.4、現行どおり)。
- 無関係な整形をしない(web に Prettier 設定はない)。コメント・コミットメッセージは日本語。コミットメッセージに issue/PR 番号を書かない。
- push 前の検証: `cd server && go test ./... && golangci-lint run ./...`、`cd web && npm run lint && npm test && npm run build`、`docker build .`、ワークフローを触ったら actionlint。

## 計画で決めたこと

| 論点 | 決定 |
|---|---|
| フォントの `.woff` | 申し送りの「サブセットに絞る」案は採らない。`japanese-400.css` などの単体サブセットも `.woff` を併記しているうえ `unicode-range` が無く、初回にウェイトごと 884KB を一括で読む形に悪化するため。日本語以外のサブセットを外しても 280KB しか減らない。代わりに Vite プラグインで fontsource の CSS(minify 前のソース)から `.woff` の `url()` を外し、`.woff` が 1 つでも出力されたらビルドを失敗させる |
| サイズ予算の測り方 | CI の image ジョブで `docker build -t mindstock:ci .` → `docker create` → `docker export \| wc -c`。`docker image inspect` の値は containerd ストアで実態より大きく出るので使わない |
| ベースイメージの固定 | `FROM` を「完全なタグ@digest」にする。Renovate の dockerfile マネージャは標準で digest を追うので、コメントは不要 |
| golangci-lint の固定 | `golangci-lint-action` の `version` に `v2.15.0`(ローカルと同じ)を入れ、`security.yml` と同じ `# renovate: datasource=...` コメントを付ける |
| トークン更新の経路 | `automaticSilentRenew: false` にし、更新は `getToken` だけが行う。期限の 60 秒前から更新する。同時呼び出しは既存どおり 1 本に束ねる。これで自動更新との二重使用が無くなる |
| 更新失敗の区別 | `signinSilent` が `ErrorResponse` を投げた、または `null` を返した → IdP に拒否されたとみなし、`removeUser` してから `null` を返す。それ以外の例外(`TypeError`、`ErrorTimeout`、5xx の `Error`)→ ユーザ情報を残して例外を投げ直す。API クライアントの `onRequest` で例外が出るとその呼び出しが失敗し、TanStack Query の再試行と画面のエラー表示に乗る。SSE は `fetch` が投げると `onerror` 経由で再接続する(既存の仕組み) |
| 401 のとき | `onUnauthorized` で `auth.signOut()`(= `removeUser`)してから /welcome へ遷移する。サーバが拒否したトークンを localStorage に残さない。通信障害では 401 にならないので、refresh token を消すのはサーバかIdP に拒否されたときだけ |
| 対象外 | phase6 申し送りの「後続で対応する」: `shortageOf` のサーバ計算化、`unarchiveProduct` の 409、数量の上限と int32、`.gitleaksignore`、memory の古い記述。いずれもこのフェーズでは扱わず、申し送りに残す。複数タブが同じ refresh token を同時に使う競合も対象外(タブ間の排他は持たない) |

## Review Focus

1. **アクセストークンの期限が近い状態で画面を開く**: 期限 60 秒以内なら、API 呼び出しの前に 1 回だけ更新して新しいトークンで送る。→ Task 4 のテスト「期限の 60 秒前に入ったら更新する」。
2. **翌朝の再訪で refresh token が IdP 側で失効している**: /welcome に戻り、localStorage にユーザ情報が残らない。→ Task 4 のテスト「拒否されたらユーザ情報を消して null」。
3. **機内モード・Wi-Fi 切替の瞬間に更新が走る**: サインアウトされず、通信が戻ればそのまま使える。→ Task 4 のテスト「通信障害では例外を投げ、ユーザ情報を消さない」と、`createApi` のテスト「getToken が投げたらリクエストを送らない」。
4. **fontsource の更新で CSS の書式が変わる**: 黙って `.woff` が混ざらず、ビルドが落ちる。→ Task 1 のテスト「置換できない @font-face があれば投げる」「.woff が出力されたら投げる」。
5. **機能追加でイメージが膨らむ**: 55MB を超えたら CI の image ジョブが落ち、実サイズがログに出る。→ Task 2 の検証(上限を一時的に小さくして落ちることを確認)。

---

### Task 1: フォントの `.woff` を Vite プラグインで外す

**Files:**
- Create: `web/vite-plugins/woff2Only.ts`
- Create: `web/vite-plugins/woff2Only.test.ts`
- Modify: `web/vite.config.ts`(`plugins` に追加)
- Modify: `web/tsconfig.json`(`include` に `vite-plugins` を追加)
- Modify: `Dockerfile:10-14`(`rm` と `sed` の `RUN` とそのコメントを削除)

**Interfaces:**
- Produces: `export function woff2Only(): Plugin`(`vite` の `Plugin`)。`export function stripWoff(css: string): string`(テスト用に公開)

- [ ] **Step 1: 失敗するテストを書く**(`woff2Only.test.ts`)

```ts
const face = `@font-face {
  font-family: 'M PLUS Rounded 1c';
  src: url(./files/x-0-400-normal.woff2) format('woff2'), url(./files/x-0-400-normal.woff) format('woff');
}`;

it("woff の url を外し woff2 だけを残す", () => {
  expect(stripWoff(face)).toContain("src: url(./files/x-0-400-normal.woff2) format('woff2');");
  expect(stripWoff(face)).not.toMatch(/\.woff\)/);
});
it("woff を含まない CSS はそのまま", () => {
  const css = "a{color:red}";
  expect(stripWoff(css)).toBe(css);
});
it("置換後も .woff) が残る @font-face があれば投げる", () => {
  const odd = face.replace(", url(", " , url("); // 書式が変わった想定
  expect(() => stripWoff(odd)).toThrow(/woff/);
});
it("generateBundle で .woff が出力されていたら投げる", () => {
  // plugin.generateBundle を this.error を持つ最小のコンテキストで呼ぶ。
  // bundle = { "assets/a.woff": { type: "asset", fileName: "assets/a.woff" } } → this.error が呼ばれる
  // bundle = { "assets/a.woff2": ... } → 呼ばれない
});
```

- [ ] **Step 2: 失敗を確認する** — `cd web && npx vitest run vite-plugins` → モジュールが無くて FAIL

- [ ] **Step 3: 実装する**
  - `stripWoff`: 正規表現 `/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g` で除去。除去後に `/\.woff\)/` が残れば `Error("woff2Only: .woff の url を外せませんでした(fontsource の CSS 書式が変わった可能性)")` を投げる。
  - `woff2Only()`: `name: "woff2-only"`、`enforce: "pre"`。`transform(code, id)` は `id` が `/@fontsource\/.*\.css$/` に一致するときだけ `stripWoff(code)` を返す。`generateBundle(_, bundle)` は `fileName` が `.woff` で終わるものがあれば `this.error(...)`。
  - `vite.config.ts` の `plugins` を `[woff2Only(), react(), tailwindcss()]` にする。
  - Dockerfile の `RUN rm -f ... && sed ...` と直前の 2 行コメントを削除する。

- [ ] **Step 4: テストとビルドで確かめる**
  - `cd web && npm test && npm run lint && npm run build` → すべて成功
  - `ls ../server/web/dist/assets/*.woff 2>/dev/null | wc -l` → `0`
  - `ls ../server/web/dist/assets/*.woff2 | wc -l` → `378`(変更前のビルドと同じ数。読み込む範囲が変わっていないことの確認。変更前は woff2 378 / woff 378)
  - `cat ../server/web/dist/assets/*.css | grep -o '@font-face' | wc -l` → `378`
  - `docker build .` → 成功

- [ ] **Step 5: コミット** — `fix(web): フォントの woff を Vite プラグインで外し、Dockerfile の後処理をやめる`

### Task 2: CI にイメージサイズの予算チェックを入れる

**Files:**
- Modify: `.github/workflows/ci.yml`(`image` ジョブ)

**Interfaces:** なし

- [ ] **Step 1: image ジョブを書き換える**
  - `Build image` を `docker build -t mindstock:ci .` にする。
  - 次のステップ `Image size budget` を足す。`env: { BUDGET_BYTES: "55000000" }`。`docker create --name size mindstock:ci` → `docker export size | wc -c` で実サイズを取り、`echo` で「実サイズ / 上限」をバイトと MB の両方で出し、上限を超えたら `::error::` を出して `exit 1`。コメントに「`docker image inspect` は containerd ストアで実態より大きく出るので export で測る」「上限はユーザ決定、設計書の目安は 50MB」と書く。

- [ ] **Step 2: ローカルで同じ手順を流す**
  - ステップの shell をそのまま手元で実行し、amd64 で 47MB 前後・成功になること(`docker build --platform linux/amd64` を使う)
  - `BUDGET_BYTES=40000000` にして実行し、`exit 1` とエラー行が出ること

- [ ] **Step 3: actionlint** — `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12` → 指摘なし

- [ ] **Step 4: コミット** — `ci: イメージの実サイズを測り、55MB を超えたら落とす`

### Task 3: ベースイメージと golangci-lint のバージョンを固定する

**Files:**
- Modify: `Dockerfile`(3 つの `FROM`)
- Modify: `.github/workflows/ci.yml:42-45`(golangci-lint ステップ)

**Interfaces:** なし

- [ ] **Step 1: `FROM` を完全なタグ@digest にする**(2026-11-30 に `docker buildx imagetools inspect` で取得した値)
  - `node:26.13.1-alpine@sha256:<取得値>` — `node:26-alpine` の digest は `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5`。完全タグ `26.13.1-alpine` の digest を取り直して一致を確認してから書く
  - `golang:1.27.4-alpine@sha256:<取得値>` — `golang:1.27-alpine` は `sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280`。同様に確認
  - `gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab`

- [ ] **Step 2: golangci-lint を固定する** — action の `with` に `version: v2.15.0` を足し、直前に `# renovate: datasource=github-releases depName=golangci/golangci-lint` を書く。CI の直近の実行ログで現在解決されているバージョンを `env -u GITHUB_TOKEN gh run view --log` などで確認し、2.15.0 と違えばその差で新たな指摘が出ないかを `golangci-lint run ./...` で確かめる

- [ ] **Step 3: 検証** — `docker build .` 成功、actionlint 指摘なし

- [ ] **Step 4: コミット** — `build: ベースイメージを digest で、golangci-lint をバージョンで固定する`

### Task 4: トークン更新を 1 経路にし、拒否と通信障害を区別する

**Files:**
- Modify: `web/src/app/auth.ts`
- Modify: `web/src/app/auth.test.ts`
- Modify: `web/src/main.tsx:24-27`(`onUnauthorized`)
- Test: `web/src/api/client.test.ts`(無ければ作成)

**Interfaces:**
- Consumes: oidc-client-ts の `ErrorResponse`(`instanceof` で判定)
- Produces: `type TokenSource = Pick<UserManager, "getUser" | "signinSilent" | "removeUser">`。`createTokenGetter(manager: TokenSource): () => Promise<string | null>` — シグネチャは据え置きで、通信障害のときは reject する。`export const REFRESH_MARGIN_SECONDS = 60`

- [ ] **Step 1: 失敗するテストを書く**(`auth.test.ts`。既存の `user()` に `expires_in?: number` を足し、`manager()` に `removeUser: vi.fn().mockResolvedValue(undefined)` を足す)
  - 「期限の 60 秒前に入ったら更新する」: `expired: false, expires_in: 30, refresh_token: "r"` → `"new"`、`signinSilent` 1 回
  - 「期限まで 60 秒より長ければ更新しない」: `expires_in: 120` → 元のトークン、`signinSilent` 0 回
  - 「拒否されたらユーザ情報を消して null」: `signinSilent` が `new ErrorResponse({ error: "invalid_grant" })` で reject → `null`、`removeUser` 1 回
  - 「更新結果が null ならユーザ情報を消して null」
  - 「通信障害では例外を投げ、ユーザ情報を消さない」: `new TypeError("Failed to fetch")` で reject → `rejects.toThrow`、`removeUser` 0 回
  - 「タイムアウトでも例外を投げる」: `new ErrorTimeout("Network timed out")` → reject、`removeUser` 0 回
  - 既存の「期限切れで更新に失敗すれば null」は「拒否されたら…」に置き換える(`new Error("invalid_grant")` は通信障害扱いになるため)
  - `client.test.ts`: 「getToken が投げたらリクエストを送らずに失敗する」— `fetch` を `vi.fn` で差し替え、`api.GET(...)` が reject し `fetch` が呼ばれないこと、`onUnauthorized` が呼ばれないこと

- [ ] **Step 2: 失敗を確認する** — `cd web && npx vitest run src/app/auth.test.ts src/api` → 新しいテストが FAIL

- [ ] **Step 3: 実装する**
  - `createTokenGetter`: 更新が要る条件を `user.expired || (user.expires_in !== undefined && user.expires_in <= REFRESH_MARGIN_SECONDS)` にする(refresh token が無ければ従来どおり、期限内なら今のトークン、期限切れなら `null`)。`refresh()` の `.catch(() => null)` をやめ、`ErrorResponse` か結果 `null`/期限切れ のときは `await manager.removeUser()` して `null`、それ以外の例外はそのまま reject する。進行中の更新の共有は維持する。
  - `createAuth`: `automaticSilentRenew: false`。`maxSilentRenewTimeoutRetries` は自動更新用なので削除。コメントで「更新は getToken だけが行う(自動更新と同時に走ると refresh token を二重に使うため)」と書く。
  - `main.tsx` の `onUnauthorized`: `void auth.signOut()` を先頭に足す(遷移は待たない)。

- [ ] **Step 4: 通す** — `cd web && npm test && npm run lint && npm run build` → すべて成功

- [ ] **Step 5: コミット** — `fix(web): トークン更新を getToken に一本化し、通信障害ではサインアウトしない`

### Task 5: 申し送りを書く

**Files:**
- Create: `docs/superpowers/plans/2026-11-30-go-react-phase7-followups.md`
- Modify: `docs/superpowers/plans/2026-11-29-go-react-phase6-followups.md`(「フェーズ 7 に回す」の各項目に「フェーズ 7 で対応済み」と追記)

- [ ] **Step 1: 申し送りを書く** — 内容: 実機での通し確認が未実施であること(サインイン・翌日の再訪・通信断の 3 シナリオをユーザに依頼する手順つき)、測ったイメージサイズ(変更後の amd64/arm64)、計画の「対象外」の一覧、計画から変えたこと

- [ ] **Step 2: コミット** — `docs: フェーズ 7 の申し送りを書く`

## 実機確認(ユーザに依頼する。自動では行わない)

1. サインイン → 在庫画面が出る
2. DevTools で localStorage の `oidc.user:*` の `expires_at` を現在 +30 秒に書き換えて操作 → Network に token エンドポイントへの refresh が 1 回出て、操作が成功する
3. DevTools の Network を Offline にして操作 → サインアウトされずエラー表示、Online に戻して再操作で成功
4. 設定からサインアウト → localStorage から `oidc.user:*` が消える
