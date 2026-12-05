# household(世帯)機能仕様書

## 機能概要

household(世帯)は、在庫を共有する居住者の集まりを管理する機能である。提供する操作は次の 5 系統。

1. **世帯の作成** — 居住者が新しい世帯を作り、自分がオーナーになる。
2. **世帯への参加** — オーナーが発行した 6 桁の招待コードを使って、他の居住者が世帯に加わる。参加前にコードのプレビュー(どの世帯にどの役割で入るか)を確認できる。
3. **メンバー管理** — オーナーがメンバーの役割を変更したり、メンバーを世帯から外したりする。オーナー以外のメンバーは自分の意思で退出できる。
4. **世帯情報と招待の管理** — オーナーが世帯名を変更し、招待コードを発行・一覧・失効する。
5. **所属世帯の一覧** — 居住者が自分の所属している世帯を一覧し、フロントエンドで切り替える。

オーナーは世帯の作成者 1 人に固定される。招待や役割変更で付与できる役割は `member`(編集できる)と `viewer`(閲覧のみ)だけで、オーナーの付与・譲渡はできない。

household は同時に、アプリケーション全体の横方向認可(テナント境界)の基盤でもある。product / stock の `Service` は世帯集約を読み、`Household.RequireMember` / `RequireCanEditStock` / `RequireCanManageMaster` で「操作者がその世帯のメンバーか」「在庫を編集できるか」「マスタを管理できるか」を確かめる。非メンバー(世帯が存在しない場合を含む)は常に `404`、メンバーだが権限が足りない場合は常に `403` になる。

世帯の変更は SSE(`household.changed` / `membership.revoked`)で、同じ世帯を開いている他のメンバーの画面へリアルタイムに反映される。

関連コンテキスト参照: resident(居住者・表示名)、inventory(世帯が所有する商品・在庫)。

## ユースケース

### UC3: 世帯を作成する

- **アクター**: 登録済みの居住者
- **基本フロー**:
  1. 利用者が世帯名を入力して作成を実行する(オンボーディングの世帯名ステップ、「世帯が必要」画面(`/need-household`)、世帯切替ダイアログのいずれか)。作成ダイアログ(`CreateHouseholdDialog`)は trim 後 1〜30 文字でないと送信ボタンを有効にせず、trim した名前を送る(オンボーディングでは世帯名が空なら作成せず「世帯が必要」画面へ進む。関連コンテキスト参照: resident)。
  2. フロントエンドが `POST /api/households` に `{"name": …}` を送る。
  3. `Handler.CreateHousehold` が `RequireRegistered` で操作者の居住者をセッションから取り出し、`household.NewName` で世帯名を検証する。
  4. `Service.Create` が `household.Create(name, actor)` で世帯 ID(UUIDv7)を採番し、操作者を唯一のオーナーとして世帯を組み立て、1 トランザクションで `Repository.Create`(世帯行とメンバー行の登録)を行う。
  5. 作成された世帯が `201` と `Household` で返る。フロントエンドはその世帯を一覧キャッシュへ先に入れてアクティブにし(`useActivateHousehold`)、世帯一覧を取り直してアプリ本体へ遷移する。
- **代替・例外フロー**:
  - 世帯名が trim 後 1〜30 文字の範囲外 → `domain.ErrValidation` → `400`(`code: validation`)。
  - 未登録セッション → `403`(`code: not_registered`)。
  - 作成時はイベントを発行しない(メンバーが本人しかいないため)。

### UC4: 招待コードで世帯に参加する

- **アクター**: 登録済みの居住者(参加者)
- **基本フロー**:
  1. 利用者が招待コードを入力する。フロントエンドは trim・大文字化して(`normalizeCode`)入力欄に表示する。
  2. コードが 6 文字かつ許可文字だけになったら、フロントエンドが `GET /api/invitations/{code}` を呼び、参加先の世帯名と付与される役割を表示する。プレビューが取れて初めて「参加する」ボタンが有効になる。
  3. 利用者が参加を実行し、フロントエンドが `POST /api/invitations/{code}/join` を送る。
  4. `Handler.JoinHousehold` が `household.NewCode` でコードを正規化・検証し、`Service.Join` を呼ぶ。
  5. `Service.Join` が参加のトランザクションとは別に、総当たり対策の上限を確かめてから招待をコードで引き(`findInvitation`。プレビューと共通)、未失効を確かめる。続いて 1 トランザクション内で、招待が指す世帯を行ロック付きで読み(`FindByIDForUpdate`)、並行する失効を取りこぼさないよう招待を読み直して再度未失効を確かめる。`Household.Join` で招待の役割を付けて参加させ、`Repository.Save` で保存する。
  6. コミット後、`household.changed` を発行する。
  7. 参加後の世帯が `200` と `Household` で返る。フロントエンドはその世帯をアクティブにしてアプリ本体へ遷移する。
- **代替・例外フロー**:
  - コードが 6 文字でない、または許可されていない文字を含む → フロントエンドは 6 文字以上になった時点で「コードが正しくありません」と表示し、プレビューも参加も送らない。サーバに届いた場合は `domain.ErrValidation` → `400`。
  - コードに対応する招待が無い → `domain.ErrNotFound` → `404`。フロントエンドは「招待コードが見つかりません」と表示する。この失敗は総当たり対策として居住者ごとに記録する(`invitation_failures`)。
  - 直近 1 時間(`AttemptWindow`)に、存在しないコードでの照会・参加の失敗が 10 回(`MaxFailedAttempts`)に達している → 招待を引かずに `domain.ErrTooManyAttempts` → `429`(`code: too_many_requests`)。正しいコードでも断り、断った試行は失敗に数えない。古い失敗が 1 時間を過ぎれば、再び照会・参加できる。フロントエンドは「試行回数が多すぎます。しばらくしてからやり直してください」と表示する。形式不正(`400`)・失効済み(`409`)・成功は失敗に数えない。
  - 招待が失効済み → `domain.ErrConflict` → `409`。プレビューの時点で `409` になるので参加ボタンは有効にならない。参加の実行中に失効された場合も `409` で、所属は変わらない。フロントエンドは「この招待コードは無効です」と表示する。
  - 既にその世帯のメンバーである居住者が参加した → 何もしない(役割は変わらず、メンバーも増えない)。`200` で世帯を返す。オーナーが自分の発行した招待で参加してもオーナーのまま。この場合も `household.changed` は発行される。

### UC5: 所属世帯を一覧する / 切り替える

- **アクター**: 登録済みの居住者
- **基本フロー**:
  1. 登録済みセッションのとき、フロントエンドが `GET /api/households` を呼ぶ(クエリキー `["households"]`)。世帯に関する更新操作の後や、SSE の `household.changed` / `membership.revoked` を受けたときに取り直す。
  2. `Service.List` が `Repository.ListByMember` で、操作者が所属する世帯を作成順に返す。各世帯はメンバー一覧(オーナーが先頭、以降は参加順)と、操作者自身の役割(`myRole`)を持つ。
  3. フロントエンドは `localStorage` のキー `mindstock.active_household.v1` に保存した世帯 ID でアクティブ世帯を選ぶ(`pickActive`)。世帯切替ダイアログで選ばれた世帯 ID を保存し直す。
- **代替・例外フロー**:
  - 所属世帯が 0 件 → `200` で空の `households` を返す(エラーにしない)。フロントエンドは「世帯が必要」画面(`/need-household`)を表示し、世帯の作成か招待コードでの参加を促す。
  - 保存した世帯 ID が一覧に無い(退出済み・除外済み・不正値) → 一覧の先頭の世帯にフォールバックし、その ID を保存し直す。
  - アクティブ世帯はサーバに保存しない。

### UC6: 世帯名を変更する

- **アクター**: 対象世帯のオーナー
- **基本フロー**:
  1. オーナーが設定画面の「世帯名を変更」から新しい世帯名を入力する。
  2. フロントエンドが `PATCH /api/households/{householdId}` に `{"name": …}` を送る。
  3. `Handler.RenameHousehold` が `household.NewName` で検証し、`Service.Rename` を呼ぶ。
  4. `Service.Rename` が 1 トランザクション内で世帯を行ロック付きで読み、`Household.Rename` で世帯管理の権限を確かめて世帯名を差し替え、`Repository.Save` で保存する。
  5. コミット後、`household.changed` を発行する。
  6. 更新後の世帯が `200` と `Household` で返る。フロントエンドは世帯一覧を取り直す。
- **代替・例外フロー**:
  - 世帯名が不正 → `400`(`code: validation`)。
  - 世帯が存在しない、または操作者がメンバーでない → `domain.ErrNotFound` → `404`。フロントエンドは世帯一覧を取り直してアクティブ世帯を選び直させる。
  - 操作者がメンバーだがオーナーでない → `domain.ErrForbidden` → `403`(`code: forbidden`)。フロントエンドはオーナー以外に改名の項目を出さない。

### UC7: 世帯から退出する

- **アクター**: 対象世帯のオーナー以外のメンバー(自分自身)
- **基本フロー**:
  1. メンバーが設定画面の「この世帯から退出」を押し、確認ダイアログで確定する。
  2. フロントエンドが `POST /api/households/{householdId}/leave` を送る。
  3. `Service.Leave` が 1 トランザクション内で世帯を行ロック付きで読み、`Household.Leave` で所属とオーナーでないことを確かめて操作者をメンバーから外し、`Repository.Save` で保存する(メンバー行を削除する)。
  4. コミット後、`household.changed` と、操作者本人宛ての `membership.revoked` を発行する(本人の別タブの購読を閉じるため)。
  5. `204` が返る。フロントエンドは世帯一覧を取り直し(アクティブ世帯が先頭の世帯か「世帯が必要」画面へ移る)、「世帯から退出しました」と通知する。
- **代替・例外フロー**:
  - 世帯が存在しない、または操作者がメンバーでない → `404`。フロントエンドは既に世帯の外にいるとみなし、世帯一覧を取り直して「世帯から退出しました」と通知する。
  - 操作者がオーナー → `domain.ErrConflict` → `409`。フロントエンドはオーナーに退出ボタンを出さない。
  - 世帯管理の権限は不要。閲覧のみのメンバーでも退出できる。

### UC8: 招待を発行する / 一覧する / 失効する

- **アクター**: 対象世帯のオーナー
- **基本フロー(一覧)**:
  1. オーナーが設定画面の「家族を招待」を押すと招待ダイアログが開き、フロントエンドが `GET /api/households/{householdId}/invitations` を呼ぶ(クエリキー `["invitations", householdId]`)。
  2. `Service.ListInvitations` が世帯管理の権限を確かめ、`InvitationRepository.ListUsable` で未失効の招待を発行順に返す。
  3. ダイアログは招待ごとにコード・付与される役割・「何度でも使えます」を表示し、コピーと失効の操作を出す。取得に失敗したら「招待コードを読み込めませんでした」と再試行を出す。
- **基本フロー(発行)**:
  1. オーナーが付与する役割(「編集できる」= `member`、「閲覧のみ」= `viewer` の 2 択)を選び、発行を押す(招待が既にあればボタンは「新しいコード」)。
  2. フロントエンドが `POST /api/households/{householdId}/invitations` に `{"role": …}` を送る。
  3. `Handler.IssueInvitation` が `household.ParseGrantableRole` で役割を検証し、`Service.IssueInvitation` を呼ぶ。
  4. `Service.IssueInvitation` が 1 トランザクション内で世帯を行ロック付きで読み、`Household.IssueInvitation` で世帯管理の権限を確かめて、`household.GenerateCode` で採番したコードの招待を作り、`InvitationRepository.Create` で登録する。コードが既存と衝突したら再採番し、最大 3 回試す。
  5. コミット後、`household.changed` を発行する。
  6. 発行された招待が `201` と `Invitation` で返る。フロントエンドは招待の一覧を取り直す。
- **基本フロー(失効)**:
  1. オーナーが一覧の「失効する」を押す。
  2. フロントエンドが `DELETE /api/households/{householdId}/invitations/{code}` を送る。
  3. `Service.RevokeInvitation` が 1 トランザクション内で世帯を行ロック付きで読み、先に世帯管理の権限を確かめてから(権限の無い人にコードの存在を漏らさないため)招待をコードで引き、`Household.RevokeInvitation` で失効させて `InvitationRepository.Save` で保存する。
  4. コミット後、`household.changed` を発行する。
  5. `204` が返る。フロントエンドは招待の一覧を取り直す。
- **代替・例外フロー**:
  - 役割に `owner` または未知の値を指定した → `domain.ErrValidation` → `400`。
  - 世帯が存在しない、または操作者がメンバーでない → `404`。フロントエンドは世帯一覧を取り直す。
  - 操作者がメンバーだがオーナーでない → `403`(`code: forbidden`)。書き込みは行われない。
  - 失効: コードの形式が不正 → `400`。コードに対応する招待が無い、または別の世帯の招待 → `404`。失効済みの招待を再度失効させてもエラーにしない(`204`)。
  - 発行: 3 回ともコードが衝突した → `500`(`code: internal`)。
  - 招待を再発行しても、既存のコードは自動では失効しない。一覧から個別に失効させる。失効した招待を有効に戻す手段は無い。

### UC9: メンバーの役割を変更する / メンバーを除外する

- **アクター**: 対象世帯のオーナー
- **基本フロー(役割変更)**:
  1. オーナーが設定画面のメンバー一覧から対象を選び、メンバーダイアログで役割(「編集できる」/「閲覧のみ」の 2 択)を選ぶ。現在と同じ役割を選んだときは送らない。
  2. フロントエンドが `PATCH /api/households/{householdId}/members/{residentId}` に `{"role": …}` を送る。
  3. `Handler.ChangeMemberRole` が `household.ParseGrantableRole` で役割を検証し、`Service.ChangeRole` を呼ぶ。
  4. `Service.ChangeRole` が 1 トランザクション内で世帯を行ロック付きで読み、`Household.ChangeRole` で世帯管理の権限・対象がメンバーであること・対象がオーナーでないことを確かめて役割を差し替え、`Repository.Save` で保存する。
  5. コミット後、`household.changed` を発行する。
  6. 更新後の世帯が `200` と `Household` で返る。フロントエンドは世帯一覧を取り直す。
- **基本フロー(除外)**:
  1. オーナーがメンバーダイアログで「世帯から外す」を押し、確認ダイアログで確定する。確認ダイアログには「有効な招待コードもすべて失効させる」のチェックがあり、既定でオンになっている(外した人が手元の古いコードで再参加できないように)。
  2. フロントエンドが `DELETE /api/households/{householdId}/members/{residentId}` を送る。チェックがオンなら `?revokeInvitations=true` を付ける。
  3. `Service.RemoveMember`(`revokeInvitations=true` なら `Service.RemoveMemberAndRevokeInvitations`)が `Household.RemoveMember` で同じ検証をして対象をメンバーから外し、`Repository.Save` で保存する(メンバー行を削除する)。失効も指定されていれば、同じトランザクションで `InvitationRepository.ListUsable` で世帯の有効な招待を引き、`Household.RevokeInvitation` で 1 件ずつ失効させて `InvitationRepository.Save` で保存する。除外に失敗すれば招待も失効しない。
  4. コミット後、`household.changed` と、外された本人宛ての `membership.revoked` を発行する。外された本人の画面には「この世帯のメンバーではなくなりました」と出て、別の世帯(無ければ「世帯が必要」画面)へ移る。
  5. `204` が返る。フロントエンドは世帯一覧と招待一覧(`["invitations", householdId]`)を取り直し、ダイアログを閉じる。
- **代替・例外フロー**(検証の順に):
  - 役割に `owner` または未知の値を指定した(役割変更) → `400`。
  - 世帯が存在しない、または操作者がメンバーでない → `404`。
  - 操作者がメンバーだがオーナーでない → `403`(`code: forbidden`)。フロントエンドはオーナー以外に役割変更・除外の操作を出さない。
  - 対象がその世帯のメンバーでない → `404`。フロントエンドは世帯一覧を取り直す。
  - 対象がオーナー(オーナー自身を対象にした場合を含む) → `domain.ErrConflict` → `409`。フロントエンドは対象がオーナーなら操作を出さず注記だけを表示する。届いた場合は「オーナーの権限は変更できません。」/「オーナーは外せません。」と通知する。

### UC10: 世帯の変更をリアルタイムに受け取る

- **アクター**: 登録済みでアクティブ世帯がある居住者(の画面)
- **基本フロー**:
  1. フロントエンドが、アクティブ世帯の 1 本だけ `GET /api/households/{householdId}/events` に接続する(`text/event-stream`)。世帯を切り替えると古い接続を閉じて張り直す。
  2. `NewEventsHandler` が登録済みを確かめ、先に世帯の購読を始めてから `Service.RequireMember` でメンバーであることを確かめる(間で外された場合の `membership.revoked` を取りこぼさないため)。
  3. 世帯の更新系のユースケースがコミットした後に発行したイベントを、`event: <名前>` と `data: {}` のフレームで流す。接続維持のため 25 秒ごとに `: ping` のコメント行を送る。
  4. フロントエンドは `household.changed` を受けたら `["households"]` / `["session"]` / `["invitations", householdId]` / `["activity", householdId]` / `["movements", householdId]` のクエリを無効化する。
  5. `membership.revoked` を受けたら `["households"]` を無効化し、「この世帯のメンバーではなくなりました」と通知する。サーバはこのイベントを送った後、その購読を閉じる。
- **代替・例外フロー**:
  - 世帯 ID の形式が不正 → `400`。世帯が存在しない、または非メンバー → `404`。未登録 → `403`(`code: not_registered`)。
  - 接続時に `403` / `404` を受けた場合も、フロントエンドは `membership.revoked` と同じ扱いにする。
  - 再接続に成功したら、切断中の取りこぼしに備えてその世帯のクエリすべてと `["households"]` を取り直す。

## API

実装: `server/internal/http`(`household_handler.go` / `invitation_handler.go` / `events_handler.go` / `errors.go`)。定義: `api/openapi.yaml`。認証はすべて Bearer JWT で、すべての操作が `RequireRegistered` を通る(未登録は `403 not_registered`)。操作者は常にセッションから取り、リクエストには現れない。

| メソッド・パス | operationId | リクエスト | レスポンス | エラー |
|---|---|---|---|---|
| `GET /api/households` | `listHouseholds` | なし | `200` `HouseholdList {households}` | `401 unauthorized` / `403 not_registered` / `500 internal` |
| `POST /api/households` | `createHousehold` | `HouseholdNameRequest {name}` | `201` `Household` | `400 validation`(世帯名の値域違反)/ `401` / `403 not_registered` / `500` |
| `PATCH /api/households/{householdId}` | `renameHousehold` | `HouseholdNameRequest {name}` | `200` `Household` | `400 validation` / `401` / `403 not_registered`・`forbidden`(オーナーでない)/ `404 not_found`(世帯が無い・非メンバー)/ `500` |
| `POST /api/households/{householdId}/leave` | `leaveHousehold` | なし | `204` | `400 validation`(世帯 ID の形式不正)/ `401` / `403 not_registered` / `404 not_found` / `409 conflict`(オーナーの退出)/ `500` |
| `PATCH /api/households/{householdId}/members/{residentId}` | `changeMemberRole` | `RoleRequest {role}` | `200` `Household` | `400 validation`(`owner` の指定を含む)/ `401` / `403 not_registered`・`forbidden` / `404 not_found`(世帯が無い・非メンバー・対象がメンバーでない)/ `409 conflict`(対象がオーナー)/ `500` |
| `DELETE /api/households/{householdId}/members/{residentId}` | `removeMember` | クエリ `revokeInvitations`(任意、既定 `false`。`true` なら世帯の有効な招待もすべて失効させる) | `204` | `400 validation` / `401` / `403 not_registered`・`forbidden` / `404 not_found` / `409 conflict`(対象がオーナー)/ `500` |
| `GET /api/households/{householdId}/invitations` | `listInvitations` | なし | `200` `InvitationList {invitations}`(未失効のみ、発行順) | `400 validation` / `401` / `403 not_registered`・`forbidden` / `404 not_found` / `500` |
| `POST /api/households/{householdId}/invitations` | `issueInvitation` | `RoleRequest {role}` | `201` `Invitation` | `400 validation` / `401` / `403 not_registered`・`forbidden` / `404 not_found` / `500`(コードの衝突が 3 回続いた場合を含む) |
| `DELETE /api/households/{householdId}/invitations/{code}` | `revokeInvitation` | なし | `204` | `400 validation`(コードの形式不正)/ `401` / `403 not_registered`・`forbidden` / `404 not_found`(招待が無い・別の世帯の招待)/ `500` |
| `GET /api/invitations/{code}` | `previewInvitation` | なし | `200` `InvitationPreview {householdName, role}` | `400 validation` / `401` / `403 not_registered` / `404 not_found` / `409 conflict`(失効済み)/ `429 too_many_requests`(失敗が上限に達した)/ `500` |
| `POST /api/invitations/{code}/join` | `joinHousehold` | なし | `200` `Household` | `400 validation` / `401` / `403 not_registered` / `404 not_found` / `409 conflict`(失効済み)/ `429 too_many_requests`(失敗が上限に達した)/ `500` |

主なスキーマ:

| スキーマ | 形 |
|---|---|
| `Household` | `{id, name, myRole, members}`。`myRole` は操作者自身の役割 |
| `Member` | `{residentId, displayName, role}`。`members` はオーナーが先頭、以降は参加順 |
| `Role` | `owner` / `member` / `viewer`(レスポンスで使う) |
| `GrantableRole` | `member` / `viewer`(`RoleRequest` / `Invitation` / `InvitationPreview` で使う。`owner` は受け付けない) |
| `Invitation` | `{code, role}` |
| `InvitationPreview` | `{householdName, role}`。世帯 ID は含めない(まだメンバーでない人に内部の識別子を見せない) |

- 招待コードのパスパラメータは、サーバで trim・大文字化してから検証する(小文字や前後の空白を含むコードも受け付ける)。
- パスパラメータの形式不正(UUID でない世帯 ID・居住者 ID)は、生成コードの `ErrorHandler` が `domain.ErrValidation` として `400` にする。
- プレビューと参加は世帯 ID を取らないので、非メンバーでも呼べる。
- 一覧・作成は世帯を指定しないので、`403` は `not_registered` だけになる。
- 入力の検証(世帯名・役割・コード)はメンバー確認より先に行う。非メンバーが不正な値を送ると `404` ではなく `400` になる。

### SSE: `GET /api/households/{householdId}/events`

1 イベントごとに flush するため、`api/openapi.yaml` には載せず、生成コードを通さない gin のルートとして登録している(`router.go` の `eventsRoute`)。data の型(`EmptyEventData`)だけは `api/openapi.yaml` に定義している。

| 契機(`Service` のメソッド) | 発行するイベント | 届く先 |
|---|---|---|
| `Rename` / `ChangeRole` / `IssueInvitation` / `RevokeInvitation` / `Join` | `household.changed` | その世帯の購読者全員 |
| `RemoveMember` | `household.changed` → `membership.revoked` | 前者は購読者全員。後者は外された本人の購読だけで、届けた後その購読を閉じる |
| `Leave` | `household.changed` → `membership.revoked` | 同上(後者は退出した本人。別タブの購読も閉じる) |
| resident の `Rename` | 本人が所属する各世帯に `household.changed` | 関連コンテキスト参照: resident |
| `Create` / 読み取り系 | なし | — |

data はどちらも空オブジェクト `{}`。イベントは「何が変わったか」だけを伝え、データ本体は含めない。同じ経路で在庫・商品のイベント(`stock.changed` / `product.changed`。data は `ProductEventData`)も流れる(関連コンテキスト参照: inventory)。

## データモデル

### 集約: `household.Household`

`server/internal/domain/household/household.go`

```
Household
├── ID: household.ID(UUIDv7)
├── Name: household.Name
└── Members: []household.Member(先頭がオーナー、以降は参加順)
    ├── Resident: resident.Resident
    └── Role: household.Role
```

- 値型の struct。更新メソッドは元の値を変えず、新しい `Household` を返す。
- メンバーは居住者 ID ではなく `resident.Resident` ごと保持する(表示名を含む)。
- ファクトリ: `Create(name, owner)`(作成者を唯一のオーナーとする世帯を作る)。
- 参照: `Owner()`(先頭のメンバー)/ `RoleOf(id)`(非メンバーは `domain.ErrNotFound`)。
- 認可: `RequireMember` / `RequireCanEditStock` / `RequireCanManageMaster` / `RequireCanManageHousehold`。非メンバーは `domain.ErrNotFound`、メンバーだが役割が許さなければ `domain.ErrForbidden`。
- 更新: `Rename(actor, name)` / `Join(r, role)` / `ChangeRole(actor, target, role)` / `RemoveMember(actor, target)` / `Leave(actor)` / `IssueInvitation(actor, role)` / `RevokeInvitation(actor, inv)`。
  - `ChangeRole` / `RemoveMember` は、世帯管理の権限 → 対象がメンバーか → 対象がオーナーでないか、の順に確かめる。`ChangeRole` はさらに `owner` の付与を `domain.ErrValidation` で拒む。
  - `Join` は既にメンバーなら何もせず、元の世帯をそのまま返す。
  - `Leave` は権限を要さないが、オーナーは `domain.ErrConflict` で拒む。

### 値オブジェクト・区分

| 型 | 実体 | 不変条件・振る舞い | 違反時 |
|---|---|---|---|
| `household.ID` | `uuid.UUID` | `NewID()` が UUIDv7 を生成。`ParseID` で文字列から復元 | `ParseID` は不正な文字列で `domain.ErrValidation` |
| `household.Name` | `string` | 生成時に前後の空白を除く。除いた後 1〜30 文字(`utf8.RuneCountInString` で数える) | `domain.ErrValidation`(`household name must be 1-30 characters`) |
| `household.Role` | `string` | `RoleOwner`(`owner`)/ `RoleMember`(`member`)/ `RoleViewer`(`viewer`)。述語 `IsOwner` / `CanEditStock` / `CanManageMaster` / `CanManageHousehold` | `ParseRole`(3 種。DB の復元用)/ `ParseGrantableRole`(`member` / `viewer` のみ。リクエスト用)が `domain.ErrValidation` |
| `household.Member` | `resident.Resident` + `Role` | — | — |
| `household.Code` | `string` | 生成時に前後の空白を除き大文字化する。6 文字で、文字集合 `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`(紛らわしい `0` `1` `I` `O` を除く 32 文字)のみ。`GenerateCode` が `crypto/rand` で一様に採番 | `NewCode` が `domain.ErrValidation` |
| `household.Invitation` | `Code` + `HouseholdID` + `Role` + `Revoked` | `Role` は `member` / `viewer` のみ。`RequireUsable` は失効済みなら `domain.ErrConflict` | — |

`Name` と `Code` は構造体のフィールドが非公開で、`NewName` / `NewCode`(採番は `GenerateCode`)経由でのみ作れる。

### 役割と権限

権限の判定は `Role` の述語で行う(役割の外側で値を比べない)。

| 役割(UI ラベル) | 閲覧(`RequireMember`) | 在庫編集(`CanEditStock`) | マスタ管理(`CanManageMaster`) | 世帯管理(`CanManageHousehold`) |
|---|---|---|---|---|
| `owner`(オーナー) | ○ | ○ | ○ | ○ |
| `member`(編集できる) | ○ | ○ | — | — |
| `viewer`(閲覧のみ) | ○ | — | — | — |

- 閲覧: 商品・在庫の一覧、変動履歴、活動、イベントの購読(関連コンテキスト参照: inventory)
- 在庫編集: 商品の追加(カタログからの採用・独自追加)、補充・消費・訂正、手動希望
- マスタ管理: 商品の設定変更・画像、アーカイブ・復元
- 世帯管理: 世帯名の変更、役割変更、メンバーの除外、招待の発行・一覧・失効
- 退出は権限を要さない(オーナー以外のメンバーなら誰でもできる)。

### 不変条件

- 世帯にはオーナーがちょうど 1 人いる。オーナーは作成者で、付与・譲渡・降格・除外・退出のいずれもできない(付与は `400`、それ以外は `409`)。
- メンバーは重複しない(`Join` が既存メンバーを検出して何もしない)。
- 世帯名は trim 後 1〜30 文字。招待コードは 6 文字かつ許可文字のみで、システム全体で一意。

### DB テーブル(GORM モデル `householdRow` / `householdMemberRow` / `invitationRow` / `invitationFailureRow`、`infra/db/household.go`・`invitation.go`・`invitation_attempt.go`、`AutoMigrate`)

`invitation_failures`(総当たり対策の失敗の記録。追記型)を除き、更新型のテーブルで、現在の状態だけを持つ。外部キー制約は張っていない。

#### `households`

| カラム | 型 | 制約 |
|---|---|---|
| `id` | `uuid` | PRIMARY KEY |
| `name` | `varchar(30)` | NOT NULL |
| `created_at` | `timestamptz` | GORM が登録時に設定。所属世帯一覧の並び順に使う |
| `updated_at` | `timestamptz` | GORM が更新時に設定 |

#### `household_members`

| カラム | 型 | 制約 |
|---|---|---|
| `household_id` | `uuid` | PRIMARY KEY(複合) |
| `resident_id` | `uuid` | PRIMARY KEY(複合)、INDEX |
| `role` | `varchar(16)` | NOT NULL。`owner` / `member` / `viewer` |
| `created_at` | `timestamptz` | 参加順。一括登録で同値にならないよう、メンバーの並び順に 1µs ずつずらして入れる |

- `Save` は世帯名を UPDATE し、集約に無いメンバーの行を DELETE し、残りを `ON CONFLICT (household_id, resident_id) DO UPDATE SET role` で upsert する。既存メンバーの `created_at`(参加順)は保たれる。
- 退出・除外は行の物理削除で、所属の履歴は残さない。

#### `invitations`

| カラム | 型 | 制約 |
|---|---|---|
| `code` | `varchar(6)` | PRIMARY KEY(システム全体で一意) |
| `household_id` | `uuid` | NOT NULL, INDEX |
| `role` | `varchar(16)` | NOT NULL。`member` / `viewer` |
| `revoked_at` | `timestamptz` | NULL 可。NULL なら有効、値があれば失効済み |
| `created_at` | `timestamptz` | 発行順。一覧の並び順に使う |

- `Create` は `ON CONFLICT DO NOTHING` で登録し、影響行数 0 をコードの重複(`domain.ErrConflict`)とみなす。一意制約違反を起こすと PostgreSQL がトランザクションを中断させるため、同じトランザクションのまま再採番して試し直せるようにしている。
- `Save` は失効済みの `revoked_at` を保つ(再度失効しても失効時刻は変わらない)。

#### `invitation_failures`(`invitationFailureRow`、`infra/db/invitation_attempt.go`)

存在しないコードでの照会・参加の失敗を 1 件 1 行で追記する(総当たり対策)。

| カラム | 型 | 制約 |
|---|---|---|
| `id` | `bigserial` | PRIMARY KEY |
| `resident_id` | `uuid` | NOT NULL。`(resident_id, failed_at)` の複合 INDEX `invitation_failures_resident_failed_at` |
| `failed_at` | `timestamptz` | NOT NULL |

- `CountFailuresSince` は居住者の `failed_at` が起点より後の行を数える。
- `RecordFailure` は 1 行追記し、同じ居住者の `AttemptWindow` を過ぎた行を消す(行が増え続けないように)。
- 数えてから記録するまでは不可分でないので、同時に送られた試行は上限を少し超えて通りうる。約 10.7 億通りのコードに対しては問題にならないので、ロックはしない。

### 読み出し

`HouseholdRepository` は世帯行を引いた後、`household_members` と `residents` を JOIN してメンバーを一括で読み(N+1 にしない)、オーナー → `created_at` の順に並べて集約へ復元する。復元時にも `household.NewName` / `household.ParseRole` を通すため、DB の値が不正、またはメンバーが 0 人なら `corrupt household` エラー(`500`)になる。`InvitationRepository.FindByCode` は `invitations` の 1 行から `Invitation` を復元する(`revoked_at` の有無が `Revoked`)。

### application 層インターフェース

`server/internal/app/household/repository.go`

| インターフェース・メソッド | 説明 |
|---|---|
| `Repository.FindByID(ctx, id)` | 無ければ `domain.ErrNotFound` |
| `Repository.FindByIDForUpdate(ctx, id)` | 世帯行を `FOR UPDATE` でロックして読む。トランザクション内で呼ぶ |
| `Repository.FindByIDForShare(ctx, id)` | 世帯行を `FOR SHARE` でロックして読む。トランザクション内で呼ぶ。商品・在庫の更新が認可に使い、並行する役割の変更・除外とすれ違わないようにする(関連コンテキスト参照: inventory) |
| `Repository.ListByMember(ctx, rid)` | 所属する世帯を作成順に返す。0 件なら空 |
| `Repository.Create(ctx, h)` | 世帯行とメンバー行を登録 |
| `Repository.Save(ctx, h)` | 世帯名とメンバー集合(役割を含む)を `h` に一致させる。世帯が無ければ `domain.ErrNotFound` |
| `InvitationRepository.Create(ctx, inv)` | コードの重複は `domain.ErrConflict`(トランザクションは壊さない) |
| `InvitationRepository.FindByCode(ctx, c)` | 無ければ `domain.ErrNotFound` |
| `InvitationRepository.ListUsable(ctx, hid)` | 世帯の未失効の招待を発行順に返す |
| `InvitationRepository.Save(ctx, inv)` | 失効状態を更新。対象が無ければ `domain.ErrNotFound` |
| `AttemptRepository.CountFailuresSince(ctx, rid, since)` | 居住者が `since` より後に記録した失敗の回数を `household.FailedAttempts` で返す |
| `AttemptRepository.RecordFailure(ctx, rid, at)` | 失敗を 1 件記録し、期間を過ぎた古い記録を消す |

`server/internal/app/household/service.go` の `Service`(`Repository` / `InvitationRepository` / `AttemptRepository`・`app.TxRunner`・`app.Publisher`・現在時刻の `now` を依存に持つ)

| メソッド | 説明 |
|---|---|
| `Create(ctx, actor, name)` | `household.Create` → `Repository.Create`。イベントなし |
| `List(ctx, actor)` | `ListByMember` へ素通し |
| `RequireMember(ctx, actor, hid)` | SSE の接続時に使う。非メンバー・世帯なしは `domain.ErrNotFound` |
| `Rename` / `ChangeRole` / `RemoveMember` / `Leave` | トランザクション内で `FindByIDForUpdate` → 集約の更新メソッド → `Save`。コミット後に publish |
| `RemoveMemberAndRevokeInvitations(ctx, actor, hid, target)` | `RemoveMember` と同じ手順の後、同じトランザクションで `ListUsable` → `Household.RevokeInvitation` → `InvitationRepository.Save` を有効な招待すべてに行う。イベントは `RemoveMember` と同じ |
| `IssueInvitation(ctx, actor, hid, role)` | 世帯をロック → `Household.IssueInvitation` → `InvitationRepository.Create`(衝突時は再採番、最大 3 回) |
| `ListInvitations(ctx, actor, hid)` | 世帯管理の権限を確かめて `ListUsable` |
| `RevokeInvitation(ctx, actor, hid, code)` | 世帯をロック → 権限確認 → `FindByCode` → `Household.RevokeInvitation` → `InvitationRepository.Save` |
| `PreviewInvitation(ctx, actor, code)` | `findInvitation` で招待を引き、`RequireUsable` を確かめて `InvitationPreview{HouseholdName, Role}` を返す |
| `Join(ctx, actor, code)` | `findInvitation` で招待を引いて確認 → 世帯をロック → 招待を読み直して再確認 → `Household.Join` → `Save` |

`findInvitation`(非公開)は、`AttemptRepository.CountFailuresSince` の結果に `FailedAttempts.RequireAttemptsLeft` をかけて上限を確かめ、`FindByCode` が `domain.ErrNotFound` なら `RecordFailure` で記録する。失敗の記録が参加のロールバックで消えないよう、参加のトランザクションとは別に呼び、記録は専用のトランザクション(`InTx`)で行う。現在時刻は `NewService` に渡す `now` で決める。

### 他コンテキストからの参照

| 参照元 | 用途 |
|---|---|
| product / stock の `Service` | `Repository.FindByID` で世帯を読み、`RequireMember` / `RequireCanEditStock` / `RequireCanManageMaster` で認可する(関連コンテキスト参照: inventory) |
| resident の `Service.Rename` | `Repository.ListByMember` で所属世帯を引き、各世帯に `household.changed` を発行する(関連コンテキスト参照: resident) |
| `NewEventsHandler` | `Service.RequireMember` で購読の可否を決める |

### フロントエンド

| 要素 | ファイル |
|---|---|
| 所属世帯の取得・アクティブ世帯の選択 | `web/src/features/household/activeHousehold.ts`(`useHouseholds` / `useActiveHousehold` / `useActivateHousehold` / `pickActive`) |
| 招待コードの正規化・検証 | `web/src/features/household/inviteCode.ts`(`normalizeCode` / `isValidCode`) |
| 役割の述語・ラベル | `web/src/features/household/roles.ts`(`isOwner` / `canEditStock` / `canManageMaster` / `roleLabel` / `roleDescription`) |
| 画面 | `NeedHouseholdPage` / `CreateHouseholdDialog` / `JoinCodeDialog` / `HouseholdSwitcherDialog` / `InviteDialog` / `MemberDialog`(`web/src/features/household/`)、`SettingsPage`(`web/src/features/settings/`) |
| イベントの受信 | `web/src/app/useHouseholdEvents.ts` |

## エラー・例外

### ドメインエラー

`server/internal/domain` のセンチネルエラー。`fmt.Errorf("%w: …")` でラップして返す。

| エラー | 発生条件 | 発生箇所 |
|---|---|---|
| `domain.ErrValidation` | 世帯名が除去後 1〜30 文字の範囲外 | `household.NewName` |
| `domain.ErrValidation` | 招待コードが 6 文字でない、または許可文字以外を含む | `household.NewCode` |
| `domain.ErrValidation` | 役割が未知、または付与できない役割(`owner`)を指定した | `household.ParseGrantableRole` / `Household.ChangeRole` / `Household.IssueInvitation` |
| `domain.ErrValidation` | 世帯 ID の文字列が UUID でない | `household.ParseID` |
| `domain.ErrNotFound` | 世帯が無い / 操作者がメンバーでない / 対象がメンバーでない | `HouseholdRepository` / `Household.RoleOf` / `ChangeRole` / `RemoveMember` / `Leave` |
| `domain.ErrNotFound` | 招待が無い / 別の世帯の招待を失効させようとした | `InvitationRepository.FindByCode` / `Household.RevokeInvitation` |
| `domain.ErrForbidden` | メンバーだが役割が操作を許さない | `Household.RequireCanEditStock` / `RequireCanManageMaster` / `RequireCanManageHousehold` |
| `domain.ErrConflict` | オーナーの役割変更・除外・退出 | `Household.ChangeRole` / `RemoveMember` / `Leave` |
| `domain.ErrConflict` | 失効済みの招待でプレビュー・参加した | `Invitation.RequireUsable` |
| `domain.ErrConflict` | 招待コードの重複(Service 内で再採番に使い、外には出さない) | `InvitationRepository.Create` |

household 専用のエラー型は定義されていない。招待コードの衝突が 3 回続いた場合は、ドメインエラーではない通常のエラーを返す(`500`)。

### HTTP ステータスへの変換

`httpapi.WriteError`(`errors.go` の `classify`)がエラーをレスポンス `{"code", "message"}` に変換する。household に関係するものは次のとおり。

| エラー | ステータス | `code` |
|---|---|---|
| `domain.ErrValidation`(パスパラメータの形式不正・本文の欠落を含む) | 400 | `validation` |
| 未登録セッション(`errNotRegistered`) | 403 | `not_registered` |
| `domain.ErrForbidden` | 403 | `forbidden` |
| `domain.ErrNotFound` | 404 | `not_found` |
| `domain.ErrConflict` | 409 | `conflict` |
| `domain.ErrUnauthenticated` | 401 | `unauthorized` |
| `domain.ErrTooManyAttempts` | 429 | `too_many_requests` |
| その他 | 500 | `internal`(メッセージは `internal error` 固定。原因はログにだけ出す) |

### フロントエンドでの扱い

- 世帯を指定する操作の `404` は「除外済み・存在しない世帯」とみなし、`["households"]` を取り直してアクティブ世帯を選び直させる(`SettingsPage` / `InviteDialog` / `MemberDialog`)。退出の `404` は退出できたものとして扱う。
- 参加・プレビュー(`JoinCodeDialog`): `400` は「コードが正しくありません」、`404` は「招待コードが見つかりません」、`409` は「この招待コードは無効です」、`429` は「試行回数が多すぎます。しばらくしてからやり直してください」、それ以外は「招待コードを確認できませんでした」。プレビューは `retry: false` で取り、誤ったコード 1 回が失敗 1 回になるようにしている。
- 役割変更・除外(`MemberDialog`)の `409`: 「オーナーの権限は変更できません。」/「オーナーは外せません。」。
- `401` は `createApi` の `onUnauthorized` がウェルカム画面へ遷移させる(関連コンテキスト参照: session)。

## 制約事項・要確認

### 仕様として確認できる制約

- 招待に有効期限は無い。失効させるまで何度でも使える。
- 招待を再発行しても、既存のコードは自動では失効しない。メンバーを外すときは、既定で世帯の有効な招待もすべて失効させる(確認ダイアログのチェックを外せば残せる)。残した場合、外したメンバーは失効していない古いコードで再参加できる。
- 失効した招待を有効に戻す手段は無い。
- 招待コードは 6 文字・32 種の文字集合で、組み合わせは約 10.7 億通り。総当たり対策として、存在しないコードでの照会・参加の失敗を居住者ごとに数え、直近 1 時間に 10 回に達したら照会も参加も `429` で断る(UC4)。
- 招待の共有(リンク・QR コード・メール送信)は実装していない。コードをコピーして渡すだけ。
- オーナーは作成者 1 人に固定で、譲渡できない。オーナーは退出もできない。
- 世帯の削除・解散・アーカイブは実装していない。
- 1 人の居住者が所属できる世帯数、1 世帯のメンバー数に上限は無い。
- アクティブ世帯はクライアント(`localStorage`)だけが持ち、サーバには保存しない。
- 世帯名・所属の履歴は残さない(更新型のテーブル)。
- 既存メンバーの再参加は何も変えないが、`household.changed` を発行する。他のメンバーの画面が取り直すだけで害は無いので、そのままにする。
- 役割の変更・除外と並行する商品・在庫の更新は、変更のコミットを待ってから新しい役割で判定する(更新側が世帯を共有ロックで読むため。関連コンテキスト参照: inventory)。
- 入力の検証がメンバー確認より先に走る。非メンバーが不正な世帯名・役割を送ると `404` ではなく `400` になる。世帯 ID は推測できない UUID なので、`400` から漏れる情報はほぼ無い。直すには検証を世帯の確認の後ろに回す必要があり、handler で値オブジェクトに変換してから Service に渡す作りが崩れるので、そのままにする。
- `myRole` は、操作者がメンバー一覧に見つからないと空文字になる。呼び出し時点でメンバーであることを Service が保証しているので起きない。

### 後続で対応する(フェーズ 2・3 申し送り)

- **居住者の削除機能を入れる前に直す**: メンバー一覧の読み出しが居住者行との INNER JOIN で、居住者行の無いメンバーが落ちる。落ちたのがオーナーだと `Owner()` が別のメンバーを返す(関連コンテキスト参照: resident)。
