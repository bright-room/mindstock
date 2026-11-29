import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useActiveHousehold } from "../household/activeHousehold";

export function HomePlaceholder({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { active } = useActiveHousehold();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Typography variant="h4" component="h1">
        {active?.name}
      </Typography>
      <Button variant="outlined" onClick={onOpenSettings}>
        設定
      </Button>
    </main>
  );
}
