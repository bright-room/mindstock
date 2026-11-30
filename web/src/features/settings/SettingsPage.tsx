import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import { Avatar } from "../../ui/Avatar";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { ListGroup, ListRow } from "../../ui/ListGroup";
import { PageHeader } from "../../ui/PageHeader";
import { useActiveHousehold } from "../household/activeHousehold";
import { HouseholdSwitcherDialog } from "../household/HouseholdSwitcherDialog";
import { InviteDialog } from "../household/InviteDialog";
import { MemberDialog } from "../household/MemberDialog";
import { isOwner, roleLabel } from "../household/roles";
import { useSession } from "../session/useSession";
import { RenameDialog } from "./RenameDialog";

type OpenDialog = "displayName" | "householdName" | "switcher" | "leave" | "invite" | null;

type Props = {
  onSignedOut: () => void;
  onOpenProductMaster: () => void;
  onOpenArchived: () => void;
};

export function SettingsPage({ onSignedOut, onOpenProductMaster, onOpenArchived }: Props) {
  const { api, auth } = useApp();
  const queryClient = useQueryClient();
  const session = useSession();
  const { active } = useActiveHousehold();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [memberId, setMemberId] = useState<string | null>(null);

  const resident = session.data?.resident;
  if (active === null || resident === undefined) {
    return null;
  }
  const householdId = active.id;
  const owner = isOwner(active.myRole);
  const ownerMember = active.members.find((member) => isOwner(member.role));
  // 世帯一覧の再取得で除外されていれば undefined になり、ダイアログは閉じる
  const selectedMember = active.members.find((member) => member.residentId === memberId);
  if (memberId !== null && selectedMember === undefined) {
    // 除外されたメンバーが再参加しても、ダイアログが勝手に開き直らないようにする
    setMemberId(null);
  }

  const refreshHouseholds = () => queryClient.invalidateQueries({ queryKey: ["households"] });

  // 除外済み・削除済みの世帯への操作は 404 になる。一覧を取り直してアクティブ世帯を選び直させる。
  const onHouseholdError = async (error: unknown) => {
    if (error instanceof ApiError && error.status === 404) {
      await refreshHouseholds();
    }
  };

  const renameDisplayName = async (displayName: string) => {
    await api.PATCH("/api/residents/me", { body: { displayName } });
    // メンバー一覧・招待の注記の表示名は世帯一覧から来るので、そちらも取り直す
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["session"] }),
      refreshHouseholds(),
    ]);
  };

  const renameHousehold = async (name: string) => {
    try {
      await api.PATCH("/api/households/{householdId}", {
        params: { path: { householdId } },
        body: { name },
      });
    } catch (error) {
      await onHouseholdError(error);
      throw error;
    }
    await refreshHouseholds();
  };

  const leave = async () => {
    setDialog(null);
    try {
      await api.POST("/api/households/{householdId}/leave", {
        params: { path: { householdId } },
      });
    } catch (error) {
      await onHouseholdError(error);
      // 404 は既に世帯の外にいる(除外済み・世帯削除済み)ので、退出できたのと同じ結果になる。
      if (error instanceof ApiError && error.status === 404) {
        showNotice("世帯から退出しました");
      } else {
        showNotice("退出できませんでした");
      }
      return;
    }
    await refreshHouseholds();
    // 自分の接続にも membership.revoked が届くので、そのお知らせに上書きされないよう
    // 世帯一覧を取り直して接続が切り替わった後に出す
    showNotice("世帯から退出しました");
  };

  const chevron = <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-ink-sub" />;

  return (
    <main>
      <PageHeader title="設定" />
      <div className="mx-auto flex max-w-xl flex-col gap-6 px-5 pb-6 pt-4">
        <ListGroup title="アカウント">
          <ListRow
            leading={<Avatar name={resident.displayName} />}
            title={resident.displayName}
            trailing={
              <Button variant="secondary" size="sm" onClick={() => setDialog("displayName")}>
                表示名を変更
              </Button>
            }
          />
        </ListGroup>

        <ListGroup title="世帯">
          <ListRow
            title={active.name}
            subtitle={`${active.members.length}人で共有`}
            trailing={
              <Button variant="secondary" size="sm" onClick={() => setDialog("switcher")}>
                切り替え
              </Button>
            }
          />
          {owner && <ListRow title="世帯名を変更" onClick={() => setDialog("householdName")} trailing={chevron} />}
          {owner && (
            <ListRow
              title="商品マスタを編集"
              subtitle="画像・単位・最低在庫の設定／商品のアーカイブ"
              onClick={onOpenProductMaster}
              trailing={chevron}
            />
          )}
          <ListRow
            title="アーカイブした商品"
            subtitle="使うのをやめた商品の確認・復元"
            onClick={onOpenArchived}
            trailing={chevron}
          />
        </ListGroup>

        <ListGroup title="メンバー">
          {active.members.map((member) => (
            <ListRow
              key={member.residentId}
              leading={<Avatar name={member.displayName} />}
              title={
                <>
                  {member.displayName}
                  {member.residentId === resident.id && (
                    <Badge className="ml-2">あなた</Badge>
                  )}
                </>
              }
              subtitle={roleLabel(member.role)}
              onClick={() => setMemberId(member.residentId)}
              trailing={chevron}
            />
          ))}
          {owner && <Button onClick={() => setDialog("invite")}>家族を招待</Button>}
          {!owner && ownerMember !== undefined && (
            <p className="m-0 px-1 text-sm text-ink-sub">
              家族の招待はオーナー({ownerMember.displayName})が行えます。
            </p>
          )}
        </ListGroup>

        <div className="flex flex-col gap-2">
          {!owner && (
            <Button variant="danger" onClick={() => setDialog("leave")}>
              この世帯から退出
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              // 失敗するのは localStorage が使えないときで、ユーザ情報が残るので画面は移らない。
              void auth.signOut().then(onSignedOut, () => showNotice("ログアウトできませんでした"));
            }}
          >
            ログアウト
          </Button>
        </div>
      </div>

      <RenameDialog
        open={dialog === "displayName"}
        title="表示名を変更"
        label="表示名"
        initial={resident.displayName}
        maxLength={100}
        onClose={() => setDialog(null)}
        onSubmit={renameDisplayName}
      />
      <RenameDialog
        open={dialog === "householdName"}
        title="世帯名を変更"
        label="世帯名"
        initial={active.name}
        maxLength={30}
        onClose={() => setDialog(null)}
        onSubmit={renameHousehold}
      />
      <HouseholdSwitcherDialog open={dialog === "switcher"} onClose={() => setDialog(null)} />
      <InviteDialog open={dialog === "invite"} household={active} onClose={() => setDialog(null)} />
      {selectedMember !== undefined && (
        <MemberDialog
          open
          household={active}
          member={selectedMember}
          onClose={() => setMemberId(null)}
        />
      )}
      <Dialog
        open={dialog === "leave"}
        onClose={() => setDialog(null)}
        title="この世帯から退出"
        description="この世帯から退出しますか? 在庫の共有が解除されます。"
        actions={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              やめる
            </Button>
            <Button variant="danger" onClick={() => void leave()}>
              退出する
            </Button>
          </>
        }
      />
    </main>
  );
}
