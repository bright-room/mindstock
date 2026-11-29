import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../ui/Button";
import { PageHeader } from "../../ui/PageHeader";
import { CreateHouseholdDialog } from "./CreateHouseholdDialog";
import { JoinCodeDialog } from "./JoinCodeDialog";
import { useActivateHousehold, type Household } from "./activeHousehold";

type Dialog = "create" | "join" | null;

export function NeedHouseholdPage({ onReady }: { onReady: () => void }) {
  const queryClient = useQueryClient();
  const activate = useActivateHousehold();
  const [dialog, setDialog] = useState<Dialog>(null);

  const finish = async (household: Household) => {
    activate(household);
    await queryClient.invalidateQueries({ queryKey: ["households"] });
    onReady();
  };

  return (
    <main className="min-h-screen bg-ground">
      <PageHeader title="まだ世帯がありません">
        <p className="m-0 text-[13px] text-band-sub">
          在庫の管理をはじめるには、世帯をつくるか、招待コードで参加してください。
        </p>
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-5 pb-6 pt-6">
        <Button onClick={() => setDialog("create")}>世帯をつくる</Button>
        <Button variant="secondary" onClick={() => setDialog("join")}>
          招待コードで参加
        </Button>
      </div>
      <CreateHouseholdDialog
        open={dialog === "create"}
        onClose={() => setDialog(null)}
        onCreated={(household) => void finish(household)}
      />
      <JoinCodeDialog
        open={dialog === "join"}
        onClose={() => setDialog(null)}
        onJoined={(household) => void finish(household)}
      />
    </main>
  );
}
