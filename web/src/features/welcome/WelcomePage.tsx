import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useApp } from "../../app/AppProviders";

export function WelcomePage() {
  const { auth } = useApp();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Typography variant="h3" component="h1">
        mindstock
      </Typography>
      <Button variant="contained" size="large" onClick={() => void auth.signIn()}>
        サインイン
      </Button>
    </main>
  );
}
