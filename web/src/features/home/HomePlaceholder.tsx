import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useApp } from "../../app/AppProviders";
import { useActiveHousehold } from "../household/activeHousehold";

export function HomePlaceholder({
  onSignedOut,
  onOpenSettings,
}: {
  onSignedOut: () => void;
  onOpenSettings: () => void;
}) {
  const { auth } = useApp();
  const { active } = useActiveHousehold();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Typography variant="h4" component="h1">
        {active?.name}
      </Typography>
      <Button variant="outlined" onClick={onOpenSettings}>
        設定
      </Button>
      <Button
        variant="outlined"
        onClick={() => {
          void auth.signOut().then(onSignedOut);
        }}
      >
        ログアウト
      </Button>
    </main>
  );
}
