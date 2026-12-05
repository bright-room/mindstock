import { useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  useRouterState,
  type RouterHistory,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AddProductPage } from "../features/catalog/AddProductPage";
import { parseJan } from "../features/catalog/jan";
import { ArchivedPage } from "../features/catalog/ArchivedPage";
import { ProductMasterPage } from "../features/catalog/ProductMasterPage";
import { useActiveHousehold, useHouseholds } from "../features/household/activeHousehold";
import { canEditStock, canManageMaster } from "../features/household/roles";
import { NeedHouseholdPage } from "../features/household/NeedHouseholdPage";
import { OnboardingPage as OnboardingScreen } from "../features/onboarding/OnboardingPage";
import { ActivityPage } from "../features/activity/ActivityPage";
import { ShoppingPage } from "../features/shopping/ShoppingPage";
import { ProductDetailPage } from "../features/stock/ProductDetailPage";
import { StockHomePage } from "../features/stock/StockHomePage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { sessionView, useSession, type StartRoute } from "../features/session/useSession";
import { WelcomePage } from "../features/welcome/WelcomePage";
import { ErrorState } from "../ui/ErrorState";
import { Spinner } from "../ui/Spinner";
import { useApp } from "./AppProviders";
import { AppShell } from "./AppShell";
import { NoticeHost } from "./NoticeHost";
import { useHouseholdEvents } from "./useHouseholdEvents";

export function Loading() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-ground text-primary-ink">
      <Spinner />
    </div>
  );
}

export function SessionError({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-ground p-4">
      <ErrorState message="サーバーに接続できませんでした" onRetry={onRetry} retrying={retrying} />
    </main>
  );
}

// セッションの状態に応じて、読み込み中・エラー・別画面への遷移・この画面(children)を出し分ける。
function SessionGate({ route, children }: { route: StartRoute; children: ReactNode }) {
  const session = useSession();
  const households = useHouseholds();
  const view = sessionView(session, households);
  switch (view.kind) {
    case "loading":
      return <Loading />;
    case "error":
      return (
        <SessionError
          onRetry={() => {
            void session.refetch();
            void households.refetch();
          }}
          retrying={session.isFetching || households.isFetching}
        />
      );
    case "route":
      return view.route === route ? children : <Navigate to={view.route} replace />;
  }
}

function IndexPage() {
  const navigate = useNavigate();
  const { active } = useActiveHousehold();
  if (active === null) {
    return null;
  }
  return (
    <StockHomePage
      householdId={active.id}
      onOpenProduct={(productId) =>
        void navigate({ to: "/stock/$productId", params: { productId } })
      }
      onAddProduct={() => void navigate({ to: "/products/new" })}
      onOpenShopping={() => void navigate({ to: "/shopping" })}
      onScanUnknown={(jan) => void navigate({ to: "/products/new", search: { jan } })}
    />
  );
}

function ShoppingRoutePage() {
  const navigate = useNavigate();
  const { active } = useActiveHousehold();
  if (active === null) {
    return null;
  }
  return (
    <ShoppingPage
      householdId={active.id}
      onOpenProduct={(productId) =>
        void navigate({ to: "/stock/$productId", params: { productId } })
      }
    />
  );
}

function ActivityRoutePage() {
  const navigate = useNavigate();
  const { active } = useActiveHousehold();
  if (active === null) {
    return null;
  }
  return (
    <ActivityPage
      householdId={active.id}
      onOpenProduct={(productId) =>
        void navigate({ to: "/stock/$productId", params: { productId } })
      }
    />
  );
}

// ナビを出す画面(/ と /shopping と /activity と /settings)の共通レイアウト。セッションが整うまでナビは出さない。
function ShellLayout() {
  return (
    <SessionGate route="/">
      <AppShell>
        <Outlet />
      </AppShell>
    </SessionGate>
  );
}

function AddProductRoutePage() {
  const navigate = useNavigate();
  const { jan } = addProductRoute.useSearch();
  const { active } = useActiveHousehold();
  return (
    <SessionGate route="/">
      {active !== null && canEditStock(active.myRole) ? (
        <AddProductPage
          householdId={active.id}
          onBack={() => void navigate({ to: "/" })}
          onDone={() => void navigate({ to: "/" })}
          initialJan={jan}
        />
      ) : (
        <Navigate to="/" replace />
      )}
    </SessionGate>
  );
}

function ProductMasterRoutePage() {
  const navigate = useNavigate();
  const { active } = useActiveHousehold();
  return (
    <SessionGate route="/">
      {active !== null && canManageMaster(active.myRole) ? (
        <ProductMasterPage
          onBack={() => void navigate({ to: "/" })}
          onAddProduct={() => void navigate({ to: "/products/new" })}
        />
      ) : (
        <Navigate to="/" replace />
      )}
    </SessionGate>
  );
}

function ArchivedRoutePage() {
  const navigate = useNavigate();
  const { active } = useActiveHousehold();
  return (
    <SessionGate route="/">
      {active !== null && (
        <ArchivedPage householdId={active.id} onBack={() => void navigate({ to: "/settings" })} />
      )}
    </SessionGate>
  );
}

function ProductDetailRoutePage() {
  const navigate = useNavigate();
  const { active } = useActiveHousehold();
  const { productId } = productDetailRoute.useParams();
  return (
    <SessionGate route="/">
      {active !== null && (
        <ProductDetailPage
          householdId={active.id}
          productId={productId}
          onBack={() => void navigate({ to: "/" })}
        />
      )}
    </SessionGate>
  );
}

function OnboardingPage() {
  const navigate = useNavigate();
  return (
    <SessionGate route="/onboarding">
      <OnboardingScreen onFinished={(to) => void navigate({ to, replace: true })} />
    </SessionGate>
  );
}

function SettingsRoutePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return (
    <SettingsPage
      onOpenProductMaster={() => void navigate({ to: "/products" })}
      onOpenArchived={() => void navigate({ to: "/products/archived" })}
      onSignedOut={() => {
        // 別のユーザが同じタブでサインインしても前のユーザのデータが見えないよう、全て破棄する
        queryClient.clear();
        void navigate({ to: "/welcome", replace: true });
      }}
    />
  );
}

function NeedHouseholdRoutePage() {
  const navigate = useNavigate();
  return (
    <SessionGate route="/need-household">
      <NeedHouseholdPage onReady={() => void navigate({ to: "/", replace: true })} />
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
        queryClient.clear();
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
        <p className="m-0 text-base text-ink">サインインを完了できませんでした</p>
        <Link to="/welcome" replace>
          ウェルカム画面に戻る
        </Link>
      </main>
    );
  }
  return <Loading />;
}

// フックを条件付きで呼べないので子コンポーネントにする。
function HouseholdEvents({ householdId }: { householdId: string }) {
  useHouseholdEvents(householdId);
  return null;
}

// 登録済みでアクティブ世帯があるときだけ、世帯のイベントに接続する。
// 全ルートを覆う位置に置き、シェルの外(商品詳細など)や画面幅の切り替えでも接続を保つ。
function HouseholdEventsGate() {
  const session = useSession();
  const { active } = useActiveHousehold();
  if (session.data?.status !== "registered" || active === null) {
    return null;
  }
  return <HouseholdEvents householdId={active.id} />;
}

// セッションを問い合わせない画面。/welcome では 401 の遷移と問い合わせが繰り返しになりうるし、
// /auth/callback ではトークンの更新が認可コードの処理と競合しうる。
const NO_SESSION_PATHS = new Set(["/welcome", "/auth/callback"]);

function RootLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <>
      <Outlet />
      {!NO_SESSION_PATHS.has(pathname) && <HouseholdEventsGate />}
      <NoticeHost />
    </>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "shell",
  component: ShellLayout,
});
const indexRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/",
  component: IndexPage,
});
const shoppingRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/shopping",
  component: ShoppingRoutePage,
});
const activityRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/activity",
  component: ActivityRoutePage,
});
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

const needHouseholdRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/need-household",
  component: NeedHouseholdRoutePage,
});
const settingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/settings",
  component: SettingsRoutePage,
});

const addProductRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/products/new",
  // 有効な JAN のときだけ jan を持つ。不正な値は無かったことにして通常の検索画面を出す。
  // TanStack Router は検証前の検索パラメータに検証結果を重ねるので、キーを省くと不正な値が残る。undefined で上書きする
  validateSearch: (search: Record<string, unknown>): { jan?: string } => {
    const jan = parseJan(String(search.jan ?? ""));
    return { jan: jan ?? undefined };
  },
  component: AddProductRoutePage,
});

const productMasterRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/products",
  component: ProductMasterRoutePage,
});

const archivedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/products/archived",
  component: ArchivedRoutePage,
});

const productDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stock/$productId",
  component: ProductDetailRoutePage,
});

const routeTree = rootRoute.addChildren([
  shellRoute.addChildren([indexRoute, shoppingRoute, activityRoute, settingsRoute]),
  welcomeRoute,
  callbackRoute,
  onboardingRoute,
  needHouseholdRoute,
  addProductRoute,
  productMasterRoute,
  archivedRoute,
  productDetailRoute,
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, history });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
