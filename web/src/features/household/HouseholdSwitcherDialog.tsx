import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Dialog } from "../../ui/Dialog";
import { ListRow } from "../../ui/ListGroup";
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
      <Dialog
        open={open}
        onClose={onClose}
        title="世帯を切り替え"
        description="参加している世帯から選んで切り替えられます。いくつでも持てます。"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 rounded-row bg-ground p-2">
          {households.map((household) => (
            <ListRow
              key={household.id}
              title={household.name}
              subtitle={`${household.members.length}人 ・ ${roleLabel(household.myRole)}`}
              onClick={() => choose(household.id)}
              current={household.id === active?.id}
              trailing={
                household.id === active?.id ? (
                  <Check size={20} aria-hidden="true" className="shrink-0 text-primary-ink" />
                ) : undefined
              }
            />
          ))}
          </div>
          <div className="flex flex-col gap-2 rounded-row bg-ground p-2">
          <ListRow
            title="新しい世帯をつくる(空の在庫から始めます)"
            onClick={() => setSub("create")}
            trailing={<ChevronRight size={20} aria-hidden="true" className="shrink-0 text-ink-sub" />}
          />
          <ListRow
            title="招待コードで参加(家族や同居人の世帯に加わる)"
            onClick={() => setSub("join")}
            trailing={<ChevronRight size={20} aria-hidden="true" className="shrink-0 text-ink-sub" />}
          />
          </div>
        </div>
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
