import { useApp } from "../../app/AppProviders";
import { Button } from "../../ui/Button";

export function WelcomePage() {
  const { auth } = useApp();
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-band p-4 text-white">
      <h1 className="m-0 text-[34px] font-extrabold">mindstock</h1>
      <Button
        variant="secondary"
        className="focus-visible:outline-white!"
        onClick={() => void auth.signIn()}
      >
        サインイン
      </Button>
    </main>
  );
}
