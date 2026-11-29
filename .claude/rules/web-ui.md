---
paths:
  - "web/src/ui/**"
  - "web/src/theme/**"
  - "web/**/*.stories.tsx"
---

# Web UI

部品層 `web/src/ui/`、デザイントークン、Storybook の規約。見た目の決まりは UI 設計書に従う。

## Rule

### 部品層

- 部品は `web/src/ui/` の自前層に置く。土台は Radix UI(`Dialog` / `Sheet` / `Checkbox` / `RadioGroup` / `Toast`)+ Tailwind CSS v4 + `lucide-react`。MUI は使わない。
- Radix は `ui/` の中でだけ import する。画面が必要とする振る舞いが無ければ、画面で Radix を使わず `ui/` に部品を足す。
- 部品は見た目と操作だけを持つ。`useApp` や TanStack Query などのデータ取得に依存させず、値とコールバックを props で受ける。
- クラス名の結合は `cx`(`ui/cx.ts`)を使う。
- シェルは画面幅によらず下部ナビ(`BottomNav`)だけにする(サイドバーは持たない)。広い画面(840px 以上)で見た目を変えるときは Tailwind の `min-[840px]:` で行う。

### デザイントークン

- 色・角丸・フォントのトークンは `web/src/theme/index.css` の `@theme` に定義し、`bg-primary` / `text-ink` / `rounded-card` のようにトークン名のクラスで使う。部品や画面に色コード(`#e8833a` 等)を直書きしない。
- トークンを足す・変えるときは `index.css` だけを書き換え、`theme/Tokens.stories.tsx` で一覧を確かめる。
- 触れる対象は 44px 以上、コントラストは WCAG AA を満たす組み合わせだけを使う(UI 設計書)。

### Storybook

- 部品と画面はファイルの隣に `*.stories.tsx` を置き、見た目の確認とレビューに使う。`title` は `ui/<部品名>` / `features/<画面名>`。
- 部品の Story は状態を並べる(種類 × 通常 / 無効 / 読み込み中 等)。
- 画面の Story は `testing/StoryProviders.tsx` の `withApi`(偽の `Api` を `AppContextProvider` に渡す)で描き、少なくとも「通常」「空」「読み込み失敗」を置く。読み込み中・失敗は `testing/fakeApi.ts` の `pendingRoute` / `failingRoute`、サンプルデータは `testing/samples.ts` を使う。MSW は入れない。
- `@storybook/addon-a11y` の検査結果を見て、違反を残さない。
- CI は `npm run build-storybook` を流すので、Story が壊れたまま push しない。

## Why

- 部品を 1 層に集めると、見た目の変更が部品とトークンの書き換えで済み、画面ごとの見た目のぶれが無くなる。
- 色をトークン経由にすると、配色の変更が `index.css` の 1 か所で終わる。
- Story があれば、ユーザが画面を目で見てレビューでき、状態ごとの崩れにも気づける。

## How to apply

✅ `<Button variant="primary" loading={pending}>` / `className={cx("rounded-card bg-surface", active && "bg-tint")}`
❌ 画面で `@radix-ui/react-dialog` を直接 import する / `style={{ color: "#e8833a" }}` / 部品の中で `useQuery` を呼ぶ。

## 関連

- UI 設計書: [docs/superpowers/specs/2026-11-29-go-react-ui-design.md](../../docs/superpowers/specs/2026-11-29-go-react-ui-design.md)
- rule: [web-architecture](web-architecture.md) / [testing](testing.md)
