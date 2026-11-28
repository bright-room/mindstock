import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  type RouterHistory,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HomePlaceholder } from "../features/home/HomePlaceholder";
import { OnboardingNamePage } from "../features/onboarding/OnboardingNamePage";
import { sessionView, useSession, type StartRoute } from "../features/session/useSession";
import { WelcomePage } from "../features/welcome/WelcomePage";
import { useApp } from "./AppProviders";

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <CircularProgress />
    </div>
  );
}

function SessionError({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Typography>サーバーに接続できませんでした</Typography>
      <Button variant="contained" onClick={onRetry} disabled={retrying}>
        再試行
      </Button>
    </main>
  );
}

// セッションの状態に応じて、読み込み中・エラー・別画面への遷移・この画面(children)を出し分ける。
function SessionGate({ route, children }: { route: StartRoute; children: ReactNode }) {
  const session = useSession();
  const view = sessionView(session);
  switch (view.kind) {
    case "loading":
      return <Loading />;
    case "error":
      return <SessionError onRetry={() => void session.refetch()} retrying={session.isFetching} />;
    case "route":
      return view.route === route ? children : <Navigate to={view.route} replace />;
  }
}

function IndexPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return (
    <SessionGate route="/">
      <HomePlaceholder
        onSignedOut={() => {
          queryClient.removeQueries({ queryKey: ["session"] });
          void navigate({ to: "/welcome", replace: true });
        }}
      />
    </SessionGate>
  );
}

function OnboardingPage() {
  const navigate = useNavigate();
  return (
    <SessionGate route="/onboarding">
      <OnboardingNamePage onRegistered={() => void navigate({ to: "/", replace: true })} />
    </SessionGate>
  );
}

function CallbackPage() {
  const { auth } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // StrictMode の二重実行で認可コードを二度消費しないようにする
    if (started.current) {
      return;
    }
    started.current = true;
    auth
      .handleCallback()
      .then(() => {
        queryClient.removeQueries({ queryKey: ["session"] });
        return navigate({ to: "/", replace: true });
      })
      .catch((error: unknown) => {
        console.error("signin callback failed", error);
        setFailed(true);
      });
  }, [auth, navigate, queryClient]);
  if (failed) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
        <Typography>サインインを完了できませんでした</Typography>
        <Link to="/welcome" replace>
          ウェルカム画面に戻る
        </Link>
      </main>
    );
  }
  return <Loading />;
}

const rootRoute = createRootRoute({ component: Outlet });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: IndexPage });
const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  component: WelcomePage,
});
const callbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth/callback",
  component: CallbackPage,
});
const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/onboarding",
  component: OnboardingPage,
});

const routeTree = rootRoute.addChildren([indexRoute, welcomeRoute, callbackRoute, onboardingRoute]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, history });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
