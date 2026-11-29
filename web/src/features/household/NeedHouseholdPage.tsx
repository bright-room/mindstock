import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CreateHouseholdDialog } from "./CreateHouseholdDialog";
import { JoinCodeDialog } from "./JoinCodeDialog";
import { useActiveHousehold, type Household } from "./activeHousehold";

type Dialog = "create" | "join" | null;

export function NeedHouseholdPage({ onReady }: { onReady: () => void }) {
  const queryClient = useQueryClient();
  const { setActive } = useActiveHousehold();
  const [dialog, setDialog] = useState<Dialog>(null);

  const finish = async (household: Household) => {
    setActive(household.id);
    await queryClient.invalidateQueries({ queryKey: ["households"] });
    onReady();
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <Typography variant="h5" component="h1">
          まだ世帯がありません
        </Typography>
        <Typography>
          在庫の管理をはじめるには、世帯をつくるか、招待コードで参加してください。
        </Typography>
        <Button variant="contained" onClick={() => setDialog("create")}>
          世帯をつくる
        </Button>
        <Button variant="outlined" onClick={() => setDialog("join")}>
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
