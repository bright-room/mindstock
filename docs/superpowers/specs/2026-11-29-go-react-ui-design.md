# UI フェーズ 設計書(Go + React 版 web の見た目)

- 日付: 2026-11-29
- 位置づけ: Go + React フルリプレイスの UI フェーズ(4b → **UI** → 5 → 6)
- 親設計: `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`
- トーンのモック: https://claude.ai/artifact/XzxmrZNvvgrXVaMTUtd57v の「B' パントリーオレンジ」(グリッド/リスト)
- モックの原本(リポジトリ内): `docs/superpowers/ui-mock/stock-home-pantry-orange.html`。Design canvas 形式の HTML で、単体では描画されないが、要素ごとの寸法・余白・角丸・色はインライン style にそのまま書かれている。**在庫ホームの部品(帯ヘッダ・サマリカード・検索・切替・StockTile/StockRow・BottomNav)の寸法はこのファイルを正とする。** トークン値だけはこの設計書の表を正とする(コントラスト調整のため、帯まわりの 2 色をモックから変えた)

## 意図

フェーズ 4 までで画面は出揃ったが、MUI の既定値に近い見た目のままで、ユーザ評価は「めっちゃ酷い」。この UI フェーズでは見た目の方向性を新しく決め直し、全画面をそれに揃える。

実装は全面的に Claude に任される。そのため、次の 2 つを仕組みとして持たせる。

- 部品ごとにデザインが統一されていること(画面ごとに場当たりのスタイルを書かない)
- ユーザがレビューを目で見て行えること(Storybook)

## ゴール

- B' パントリーオレンジのトーンで、web の全画面の見た目を揃える。
- 見た目の値(色・角丸・余白・文字)を 1 か所のトークンに集める。
- 画面は自前の部品層 `web/src/ui/` の部品を組み合わせるだけで作り、画面固有のスタイルは配置(レイアウト)に限る。
- Storybook を導入し、部品ごとの状態一覧と主要画面を見てレビューできるようにする。
- MUI と emotion を依存から外す。

## やらないこと

- 操作の流れの変更(画面遷移・手順は 4b までのまま)。見た目と配置だけを変える。
- ダークモード(私の判断。トーンは明るい地の 1 種類だけ)。
- 新機能の追加。モックにあって現行にない要素は足さない(例外は下の「在庫ホーム」に明記したもの)。
- Storybook のホスティング(自宅 k8s 側の話。ローカルで `npm run storybook` で見る)。
- 旧 Kotlin 版モック(`docs/ref` の clay 調)への寄せ。

## 失敗とみなすこと

- 見た目は揃ったが、操作手順が増えた・迷うようになった。
- キーボード操作や読み上げが MUI のときより悪くなった(ダイアログでフォーカスが外へ逃げる、Esc で閉じない、ラジオが矢印キーで動かない等)。
- 部品層を作ったのに、画面側で色や角丸の生値を書いている(統一の仕組みが形骸化)。
- 既存のテストが意味を変えて書き換えられ、守っていた振る舞いが失われた。

## 制約

- 技術の土台は Vite + React 19 + TanStack Router/Query + Tailwind CSS v4 のまま。
- 親設計の「UI 部品 = MUI」は、この設計で **Radix UI + Tailwind** に置き換える(ユーザ決定)。親設計の該当行もこのフェーズで書き換える。
- フォントは自前配信(@fontsource)。Google Fonts の CDN は使わない(現行どおり)。
- CI の web ジョブ(`npm ci` → gen:api → lint → test → build)を通す。
- 既存テストは Testing Library の role / テキストで探している(`button` 147 箇所、`dialog` 5、`radio` 4、`checkbox` 3、`navigation` 11、`progressbar` 2 等)。置き換え後も同じ role で見つかること。テストは原則そのまま通し、変えるのは MUI 固有の構造に依存していた箇所だけにする。
- web に Prettier 設定は無い。無関係な整形差分を出さない。

## 検討した作り方

| 案 | 内容 | 結論 |
|---|---|---|
| 1. テーマに寄せる | `createTheme` に全部書き、画面は MUI を直接使う | 不採用。帯ヘッダ・ピル型ナビ・在庫タイルはテーマで表せず、画面ごとの sx が散って統一が崩れる |
| 2. MUI テーマ + 自前部品層 | MUI の上に薄い部品層を被せる | 一度推奨したが、ユーザ提案で 3 系へ。部品を自前で作るなら MUI は土台でしかなく、emotion 込みで重い |
| 3a. **Tailwind + Radix UI(採用)** | 振る舞い(フォーカス管理・キーボード・ARIA)は Radix、見た目は全部 Tailwind | **ユーザ決定**。難しいアクセシビリティを自前で書かず、見た目は完全に自前 |
| 3b. Tailwind + ブラウザ標準のみ | `<dialog>` とネイティブ input だけ | 不採用。jsdom の `<dialog>` モーダル対応が不完全でテストがつらい。シートのフォーカス制御を自前で書くことになり抜けやすい |

## 決まっていること

### トークン(B' パントリーオレンジ)

Tailwind v4 の `@theme`(`web/src/theme/index.css`)に定義し、部品はこの名前だけを使う。値はモックから取った。

| 用途 | 名前(案) | 値 |
|---|---|---|
| 地 | `ground` | `#FAF6F2` |
| 面(カード・入力) | `surface` | `#FFFFFF` |
| 文字 | `ink` | `#2A1A10` |
| 補助文字 | `ink-sub` | `#6B5446` |
| 帯(ヘッダ) | `band` | `#B5521A`(白文字 5.0:1。モックの `#C25A1C` は 4.4:1 で AA に届かないため濃くした。私の判断) |
| 帯の上の補助文字 | `band-sub` | `#FFF1E6`(`band` 上で 4.5:1。モックの `#FFE3CF` は 4.1:1 のため明るくした。私の判断) |
| 主色 | `primary` | `#E8833A`(白文字は載せない。上の文字は `ink`) |
| 主色の濃い字 | `primary-ink` | `#A84A12` |
| 淡い面 | `tint` / `tint-strong` / `tint-muted` | `#FDEBDD` / `#FFE0C2` / `#F0E4DA` |
| 線 | `line` | `#EADBD0` |
| 切らし | `status-out` | 地 `#D93A2B` / 字 `#FFFFFF` |
| そろそろ | `status-low` | 地 `#FFC46B` / 字 `#2A1A10` |
| 十分 | `status-ok` | 地 `#FBE6D6` / 字 `#8A3A0B` |
| お知らせの点 | `dot` | `#FFD08A` |
| 下部ナビの地 | `nav` | `#2A1A10`、非選択字 `#F3DCCB` |

- 角丸: 小 12px(入力内の小物・サムネ)、中 18〜20px(カード・行・タイル)、帯の下端 28px、ピル 999px。
- 文字: M PLUS Rounded 1c(400/500/700/800)。見出し 30px/800、本文 15〜16px、補助 12〜13px、最小 11px(チップのみ)。入力欄は 16px(iOS の拡大防止)。
- 触れる対象は 44px 以上。
- コントラストは WCAG AA(本文 4.5:1)を満たす組み合わせだけを使う。

### 部品層 `web/src/ui/`

画面はここの部品だけで組む。各部品に Story を置く。最低限そろえる部品(名前は案):

- 基本: `Button`(primary / secondary / ghost / danger、icon のみ)、`IconButton`、`Spinner`(role=progressbar を保つ)、`StatusChip`、`Avatar`(頭文字)、`Thumbnail`(画像 / 頭文字)
- 入力: `TextField`(ラベル・エラー表示付き)、`SearchField`、`RadioGroup`(Radix)、`Checkbox`(Radix)、`ViewToggle`(Radix ToggleGroup、リスト/グリッド)、`QuantityStepper`
- 重ね表示: `Dialog`(中央、Radix Dialog)、`Sheet`(下から出る、Radix Dialog ベース)、`Toast`(Radix Toast。現行 `NoticeHost` の置き換え)
- 骨組み: `PageHeader`(オレンジの帯。世帯名ボタン・見出し・右端アクション・帯内のカードを差し込める)、`BottomNav`(浮いたピル)、`Sidebar`(840px 以上)、`ListGroup` / `ListRow`、`EmptyState`、`ErrorState`(再試行ボタン付き)
- 在庫: `StockTile`(グリッド)、`StockRow`(リスト)、`SummaryCard`(買い物リスト件数)

アイコンは `lucide-react`。

### 在庫ホーム

モック B' のとおり。オレンジの帯に世帯名・「在庫」・お知らせ・追加、帯の中にサマリカード。帯の下に検索、「すべて · N点」とリスト/グリッド切替、在庫一覧。切替は現行どおり両方選べ、選択は localStorage に保存する(現行の動作)。

モックとの差で現行を優先するもの:

- 予測の一文(「○○はあと約 N 日で切れる予測です」)は消さない。置き場所は帯の下・一覧の上。
- 「商品を追加」は viewer には出さない(現行どおり)。
- 「自分で追加」の件数がある場合はサマリの内訳に出す(現行どおり)。

### その他の画面

在庫ホーム以外(商品詳細、補充/消費シート、訂正、買い物、活動、お知らせ、設定、世帯の作成/参加/切替/招待/メンバー、オンボーディング、ウェルカム、商品追加・商品マスタ・アーカイブ)は、個別のモックを作らない。同じ部品とトークンで組み、レビューは Storybook の画面 Story で行う。各画面の上部は `PageHeader`(帯)で統一する。戻るのある画面は帯の左に戻るボタンを置く。

帯に載せる中身は現行の各画面のヘッダに合わせる(私の判断。操作の流れを変えないため)。世帯名ボタン・お知らせは在庫ホームだけで、買い物・活動・設定は見出し(と現行にある右端の操作)だけ。`PageHeader` は「左(戻る)・世帯名・見出し・右端アクション・帯内の差し込み」を任意の slot として持つ。

重ね表示の振り分けは現行のファイル名どおり(私の判断)。`*Sheet.tsx`(MoveSheet・AddToListSheet・NotificationSheet)は `Sheet`、`*Dialog.tsx`(世帯作成・参加・切替・招待・メンバー・訂正・商品設定・名前変更)は `Dialog`。どちらも Radix Dialog ベースなので role=dialog は保たれ、既存テストはそのまま通る想定。

### 広い画面(840px 以上)

現行どおり左サイドバーに切り替える。サイドバーは白地、選択中の項目は `tint` の地に `primary-ink` の字。世帯切替とお知らせは現行どおりサイドバー側にあり、在庫ホームの帯からは消える(現行の動作)。

帯はサイドバーの右の領域いっぱいに伸ばし、帯の中身は本文と同じ最大幅で中央に揃える。下端の 28px 角丸は広い画面でも残す(私の判断)。

### Storybook

- `storybook` + `@storybook/react-vite`(導入時点の最新安定版)。`@storybook/addon-a11y` で各 Story の自動アクセシビリティ検査を見られるようにする。
- Story はファイルの隣に `*.stories.tsx` で置く。
- 部品 Story: 部品ごとに状態を並べる(例: Button の各種類 × 通常/無効/読み込み中、StatusChip の 3 状態)。
- トークン Story: 色・角丸・文字サイズを一覧する 1 ページ。
- 画面 Story: 主要画面ごとに、テストと同じやり方(`AppContextProvider` に偽の `Api` を渡す)で表示する。状態は「通常」「空」「読み込み失敗」、在庫ホームは加えて「viewer」「リスト表示」。MSW は入れない。
  - 画面 Story の土台を共通の decorator として最初に作る(私の判断): Story ごとに新しい `QueryClient`(retry なし)、メモリ履歴の TanStack Router、`AppContextProvider`。
  - 偽 `Api` とサンプルデータは、テストと Story で共有してよい(`web/src/testing/` 等に置く。私の判断)。既存テストを共有版へ移すのは任意で、移すときはテストの意味を変えない。
- Storybook の版は導入時点の最新安定版を使う。Vite 8 / React 19 / Node 26 で動かなければ、Vite 側は動かさず Storybook の版を合わせる(私の判断)。
- 表示幅はスマホ(390px)を既定にし、広い画面も切り替えて見られるようにする。
- `npm run storybook`(開発)と `npm run build-storybook` を追加する。CI の web ジョブに `build-storybook` を足し、Story が壊れたら落ちるようにする。

### 進め方の順序

1. 土台: Tailwind トークン・フォント・Storybook・Radix/lucide の導入。トークン Story。
2. 部品層: 部品と Story。
3. 画面の置き換え: 画面ごとに部品へ置き換え、画面 Story を足す。各画面でテストを通す。
4. MUI・emotion・`@fontsource/noto-sans-jp` を依存から外し、`theme.ts` を消す。親設計の UI 部品の行を書き換える。

## 実装者に任せること

- 部品の正確な API(props 名・バリアント名)とファイル分割。
- トークンの命名(上の表は案)。値はモックに従う。
- モックに無い画面の細部の配置(上の部品とトークンの範囲内で)。
- PR の分け方。
