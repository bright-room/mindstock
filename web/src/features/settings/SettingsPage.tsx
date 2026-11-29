import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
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
    showNotice("世帯から退出しました");
    await refreshHouseholds();
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col gap-8 p-4">
      <Typography variant="h5" component="h1">
        設定
      </Typography>

      <section className="flex flex-col gap-2">
        <Typography variant="h6" component="h2">
          アカウント
        </Typography>
        <Typography>{resident.displayName}</Typography>
        <Button variant="outlined" onClick={() => setDialog("displayName")}>
          表示名を変更
        </Button>
      </section>

      <section className="flex flex-col gap-2">
        <Typography variant="h6" component="h2">
          世帯
        </Typography>
        <Typography>{active.name}</Typography>
        <Typography variant="body2">{active.members.length}人で共有</Typography>
        <Button variant="outlined" onClick={() => setDialog("switcher")}>
          切り替え
        </Button>
        {owner && (
          <Button variant="outlined" onClick={() => setDialog("householdName")}>
            世帯名を変更
          </Button>
        )}
        {owner && (
          <Button variant="outlined" onClick={onOpenProductMaster}>
            <span className="flex flex-col items-center">
              <span>商品マスタを編集</span>
              <Typography variant="caption">画像・単位・最低在庫の設定／商品のアーカイブ</Typography>
            </span>
          </Button>
        )}
        <Button variant="outlined" onClick={onOpenArchived}>
          <span className="flex flex-col items-center">
            <span>アーカイブした商品</span>
            <Typography variant="caption">使うのをやめた商品の確認・復元</Typography>
          </span>
        </Button>
        <ul className="flex flex-col gap-1">
          {active.members.map((member) => (
            <li key={member.residentId}>
              <ButtonBase
                className="flex w-full items-center gap-2 py-1 text-left"
                onClick={() => setMemberId(member.residentId)}
              >
                <Typography>{member.displayName}</Typography>
                {member.residentId === resident.id && (
                  <Typography variant="caption">あなた</Typography>
                )}
                <Typography variant="caption" className="ml-auto">
                  {roleLabel(member.role)}
                </Typography>
              </ButtonBase>
            </li>
          ))}
        </ul>
        {owner && (
          <Button variant="outlined" onClick={() => setDialog("invite")}>
            家族を招待
          </Button>
        )}
        {!owner && ownerMember !== undefined && (
          <Typography variant="body2">
            家族の招待はオーナー({ownerMember.displayName})が行えます。
          </Typography>
        )}
        {!owner && (
          <Button color="error" variant="outlined" onClick={() => setDialog("leave")}>
            この世帯から退出
          </Button>
        )}
      </section>

      <Button
        variant="outlined"
        onClick={() => {
          void auth.signOut().then(onSignedOut);
        }}
      >
        ログアウト
      </Button>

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
      <Dialog open={dialog === "leave"} onClose={() => setDialog(null)}>
        <DialogTitle>この世帯から退出</DialogTitle>
        <DialogContent>
          <DialogContentText>
            この世帯から退出しますか? 在庫の共有が解除されます。
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>やめる</Button>
          <Button color="error" onClick={() => void leave()}>
            退出する
          </Button>
        </DialogActions>
      </Dialog>
    </main>
  );
}
