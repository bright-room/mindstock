import CircularProgress from "@mui/material/CircularProgress";
import { useQueryClient } from "@tanstack/react-query";
import {
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { HomePlaceholder } from "../features/home/HomePlaceholder";
import { OnboardingNamePage } from "../features/onboarding/OnboardingNamePage";
import { routeFor, useSession } from "../features/session/useSession";
import { WelcomePage } from "../features/welcome/WelcomePage";
import { useApp } from "./AppProviders";

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <CircularProgress />
    </div>
  );
}

function IndexPage() {
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  if (session.isPending) {
    return <Loading />;
  }
  if (session.isError) {
    return <Navigate to="/welcome" replace />;
  }
  const target = routeFor(session.data);
  if (target !== "/") {
    return <Navigate to={target} replace />;
  }
  return (
    <HomePlaceholder
      onSignedOut={() => {
        queryClient.removeQueries({ queryKey: ["session"] });
        void navigate({ to: "/welcome", replace: true });
      }}
    />
  );
}

function OnboardingPage() {
  const session = useSession();
  const navigate = useNavigate();
  if (session.isPending) {
    return <Loading />;
  }
  if (session.isError) {
    return <Navigate to="/welcome" replace />;
  }
  const target = routeFor(session.data);
  if (target !== "/onboarding") {
    return <Navigate to={target} replace />;
  }
  return <OnboardingNamePage onRegistered={() => void navigate({ to: "/", replace: true })} />;
}

function CallbackPage() {
  const { auth } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const started = useRef(false);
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
      .catch(() => navigate({ to: "/welcome", replace: true }));
  }, [auth, navigate, queryClient]);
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

export function createAppRouter() {
  return createRouter({ routeTree });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
