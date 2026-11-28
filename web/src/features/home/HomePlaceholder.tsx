import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useApp } from "../../app/AppProviders";

export function HomePlaceholder({ onSignedOut }: { onSignedOut: () => void }) {
  const { auth } = useApp();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Typography variant="h4" component="h1">
        ホーム
      </Typography>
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
