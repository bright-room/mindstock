import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CreateHouseholdDialog } from "./CreateHouseholdDialog";
import { JoinCodeDialog } from "./JoinCodeDialog";
import { useActivateHousehold, useActiveHousehold, type Household } from "./activeHousehold";
import { roleLabel } from "./roles";

type Sub = "create" | "join" | null;

export function HouseholdSwitcherDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { households, active, setActive } = useActiveHousehold();
  const activate = useActivateHousehold();
  const [sub, setSub] = useState<Sub>(null);

  const choose = (id: string) => {
    setActive(id);
    onClose();
  };

  const finish = async (household: Household) => {
    activate(household);
    await queryClient.invalidateQueries({ queryKey: ["households"] });
    setSub(null);
    onClose();
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle>世帯を切り替え</DialogTitle>
        <DialogContent className="flex flex-col gap-2">
          <Typography variant="body2">
            参加している世帯から選んで切り替えられます。いくつでも持てます。
          </Typography>
          <List>
            {households.map((household) => (
              <ListItemButton
                key={household.id}
                selected={household.id === active?.id}
                onClick={() => choose(household.id)}
              >
                <ListItemText
                  primary={household.name}
                  secondary={`${household.members.length}人 ・ ${roleLabel(household.myRole)}`}
                />
              </ListItemButton>
            ))}
          </List>
          <Button variant="outlined" onClick={() => setSub("create")}>
            新しい世帯をつくる(空の在庫から始めます)
          </Button>
          <Button variant="outlined" onClick={() => setSub("join")}>
            招待コードで参加(家族や同居人の世帯に加わる)
          </Button>
        </DialogContent>
      </Dialog>
      <CreateHouseholdDialog
        open={sub === "create"}
        onClose={() => setSub(null)}
        onCreated={(household) => void finish(household)}
      />
      <JoinCodeDialog
        open={sub === "join"}
        onClose={() => setSub(null)}
        onJoined={(household) => void finish(household)}
      />
    </>
  );
}
