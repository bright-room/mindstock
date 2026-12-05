import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../api/client";
import { AppProviders } from "./AppProviders";
import type { Auth } from "./auth";
import type { ConnectHouseholdEvents } from "./householdEvents";
import { createAppRouter } from "./router";

afterEach(cleanup);

function fakeAuth(overrides: Partial<Auth> = {}): Auth {
  return {
    signIn: vi.fn().mockResolvedValue(undefined),
    handleCallback: vi.fn().mockResolvedValue(undefined),
    getToken: vi.fn().mockResolvedValue("t"),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const oneHousehold = {
  households: [{ id: "h1", name: "わたしの家", myRole: "owner", members: [] }],
};

// パスごとに応答を返す GET。session / households は差し替えられる。
function routedGet(session: unknown, households: unknown = oneHousehold) {
  return vi.fn().mockImplementation(async (path: string) => {
    if (path === "/api/households") {
      return { data: households };
    }
    if (path === "/api/households/{householdId}/stocks") {
      return { data: { stocks: [] } };
    }
    return { data: session };
  });
}

function setup(
  path: string,
  get: ReturnType<typeof vi.fn>,
  auth: Auth = fakeAuth(),
  post: ReturnType<typeof vi.fn> = vi.fn(),
  events?: ConnectHouseholdEvents,
) {
  const api = { GET: get, POST: post } as unknown as Api;
  const queryClient = new QueryClient();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <AppProviders api={api} auth={auth} events={events} queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { router, queryClient };
}

describe("起動分岐", () => {
  it("401 以外の失敗はウェルカム画面へ飛ばさずエラー画面を出し、再試行できる", async () => {
    const get = routedGet({ status: "registered" });
    get.mockRejectedValueOnce(new ApiError(503, "internal", "unavailable"));
    const { router } = setup("/", get);

    expect(await screen.findByText("サーバーに接続できませんでした")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");

    await userEvent.click(screen.getByRole("button", { name: "再試行" }));

    expect(await screen.findByText("わたしの家")).toBeTruthy();
  });

  it("ネットワーク失敗(ApiError 以外)もエラー画面になる", async () => {
    const get = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { router } = setup("/onboarding", get);

    expect(await screen.findByText("サーバーに接続できませんでした")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/onboarding");
  });

  it("データがある状態での再取得失敗では現在の画面を表示し続ける", async () => {
    const get = routedGet({ status: "registered" });
    const { router, queryClient } = setup("/", get);
    expect(await screen.findByText("わたしの家")).toBeTruthy();

    get.mockRejectedValue(new ApiError(500, "internal", "boom"));
    const calls = get.mock.calls.length;
    await act(() => queryClient.refetchQueries({ queryKey: ["session"] }));

    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(calls));
    expect(screen.getByText("わたしの家")).toBeTruthy();
    expect(screen.queryByText("サーバーに接続できませんでした")).toBeNull();
    expect(router.state.location.pathname).toBe("/");
  });
});

describe("世帯の有無による分岐", () => {
  it("世帯一覧の応答が空(data 無し)ならエラー画面で、世帯 0 件扱いにしない", async () => {
    const get = vi.fn().mockImplementation(async (path: string) =>
      path === "/api/households" ? { data: undefined } : { data: { status: "registered" } },
    );
    const { router } = setup("/", get);

    expect(await screen.findByText("サーバーに接続できませんでした")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });

  it("登録済みで世帯が 0 件なら /need-household に遷移する", async () => {
    const get = routedGet({ status: "registered" }, { households: [] });
    const { router } = setup("/", get);

    expect(await screen.findByText("まだ世帯がありません")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/need-household");
  });

  it("世帯が 1 件なら在庫ホームに世帯名が出る", async () => {
    const get = routedGet({ status: "registered" });
    const { router } = setup("/need-household", get);

    expect(await screen.findByRole("heading", { name: "在庫" })).toBeTruthy();
    expect(screen.getByText("わたしの家")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });
});

describe("シェル(ナビ)", () => {
  const registered = { status: "registered", resident: { id: "r1", displayName: "たろう" } };

  it("登録済み・世帯ありで / を開くとナビが出る", async () => {
    setup("/", routedGet(registered));
    expect(await screen.findByRole("navigation")).toBeTruthy();
  });

  it("/products/new は全画面ページでナビが出ない", async () => {
    setup("/products/new", routedGet(registered));
    expect(await screen.findByRole("button", { name: "戻る" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("/products/new?jan=<有効な JAN> を開くと JAN で照会する", async () => {
    const get = vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/catalog/items/by-jan/{jan}") {
        return { data: { id: "c1", jan: "4901234567894", name: "緑茶 500ml" } };
      }
      return routedGet(registered)(path);
    });
    setup("/products/new?jan=4901234567894", get);
    expect(await screen.findByDisplayValue("緑茶 500ml")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/catalog/items/by-jan/{jan}", {
      params: { path: { jan: "4901234567894" } },
    });
  });

  it("/products/new?jan=<不正な値> は照会せず通常の検索画面を出す", async () => {
    const get = routedGet(registered);
    setup("/products/new?jan=123", get);
    expect(await screen.findByPlaceholderText("商品名 または JANコードで検索")).toBeTruthy();
    expect(get).not.toHaveBeenCalledWith("/api/catalog/items/by-jan/{jan}", expect.anything());
  });

  it("読み込み中はナビが出ない", async () => {
    setup("/", vi.fn().mockReturnValue(new Promise(() => {})));
    expect(await screen.findByRole("progressbar")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("未認証ではウェルカムへ移り、ナビが出ない", async () => {
    const auth = fakeAuth({ getToken: vi.fn().mockResolvedValue(null) });
    const { router } = setup("/", vi.fn(), auth);
    await waitFor(() => expect(router.state.location.pathname).toBe("/welcome"));
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("未登録ではオンボーディングへ移り、ナビが出ない", async () => {
    const { router } = setup("/", routedGet({ status: "unregistered" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/onboarding"));
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("接続エラー画面ではナビが出ない", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError(503, "internal", "unavailable"));
    setup("/", get);
    expect(await screen.findByText("サーバーに接続できませんでした")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("/shopping と /activity はシェル内で描画されナビが出る", async () => {
    setup("/shopping", routedGet(registered));
    expect(await screen.findByRole("heading", { name: "買い物リスト" })).toBeTruthy();
    expect(screen.getByRole("navigation")).toBeTruthy();
    cleanup();
    setup("/activity", routedGet(registered));
    expect(await screen.findByRole("heading", { name: "履歴" })).toBeTruthy();
    expect(screen.getByRole("navigation")).toBeTruthy();
  });

  it("設定からナビの「在庫」でホームへ戻れる", async () => {
    const { router } = setup("/settings", routedGet(registered));
    await userEvent.click(await screen.findByRole("button", { name: "在庫" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});

describe("世帯のイベントの接続", () => {
  const registered = { status: "registered", resident: { id: "r1", displayName: "たろう" } };
  const connectSpy = () => vi.fn<ConnectHouseholdEvents>(() => () => {});

  it("シェルの外の商品詳細でもアクティブ世帯に接続する", async () => {
    const events = connectSpy();
    setup("/stock/p1", routedGet(registered), fakeAuth(), vi.fn(), events);
    await waitFor(() => expect(events).toHaveBeenCalledTimes(1));
    expect(events.mock.calls[0][0]).toBe("h1");
  });

  it("シェルのルートでも接続する", async () => {
    const events = connectSpy();
    setup("/", routedGet(registered), fakeAuth(), vi.fn(), events);
    await waitFor(() => expect(events).toHaveBeenCalledTimes(1));
    expect(events.mock.calls[0][0]).toBe("h1");
  });

  it("世帯が無ければ接続しない", async () => {
    const events = connectSpy();
    setup("/", routedGet(registered, { households: [] }), fakeAuth(), vi.fn(), events);
    expect(await screen.findByText("まだ世帯がありません")).toBeTruthy();
    expect(events).not.toHaveBeenCalled();
  });

  it("未登録なら接続しない", async () => {
    const events = connectSpy();
    const { router } = setup("/", routedGet({ status: "unregistered" }), fakeAuth(), vi.fn(), events);
    await waitFor(() => expect(router.state.location.pathname).toBe("/onboarding"));
    expect(await screen.findByRole("button", { name: "はじめる" })).toBeTruthy();
    expect(events).not.toHaveBeenCalled();
  });

  it("/welcome ではセッションを問い合わせず接続もしない", async () => {
    const events = connectSpy();
    const get = routedGet(registered);
    setup("/welcome", get, fakeAuth(), vi.fn(), events);
    expect(await screen.findByRole("button", { name: "サインイン" })).toBeTruthy();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(get).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  });
});

describe("サインアウト", () => {
  it("世帯などのキャッシュを全て破棄する", async () => {
    const get = routedGet({
      status: "registered",
      resident: { id: "r1", displayName: "たろう" },
    });
    const { router, queryClient } = setup("/settings", get);
    expect(await screen.findByRole("heading", { name: "設定" })).toBeTruthy();
    expect(queryClient.getQueryData(["households"])).toBeDefined();

    await userEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/welcome"));
    expect(queryClient.getQueryData(["households"])).toBeUndefined();
  });
});

describe("オンボーディング", () => {
  it("世帯の作成に失敗しても /need-household へ遷移し、通知が画面に残る", async () => {
    let registered = false;
    const get = vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/households") {
        return { data: { households: [] } };
      }
      return { data: { status: registered ? "registered" : "unregistered" } };
    });
    const post = vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/residents") {
        registered = true;
        return { data: { id: "r1", displayName: "たろう" } };
      }
      throw new ApiError(500, "internal", "boom");
    });
    const { router } = setup("/onboarding", get, fakeAuth(), post);

    await userEvent.click(await screen.findByRole("button", { name: "はじめる" }));
    await userEvent.type(screen.getByLabelText("表示名"), "たろう");
    await userEvent.click(screen.getByRole("button", { name: "次へ" }));
    await userEvent.type(screen.getByLabelText("世帯名"), "田中家");
    await userEvent.click(screen.getByRole("button", { name: "確認する" }));
    await userEvent.click(screen.getByRole("button", { name: "mindstock を始める" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/need-household"));
    expect(await screen.findByText("まだ世帯がありません")).toBeTruthy();
    expect(screen.getByText("世帯を作成できませんでした")).toBeTruthy();
  });
});

describe("認可コールバック", () => {
  it("失敗したらメッセージとウェルカム画面へのリンクを出す", async () => {
    const auth = fakeAuth({ handleCallback: vi.fn().mockRejectedValue(new Error("state mismatch")) });
    const { router } = setup("/auth/callback", vi.fn(), auth);

    expect(await screen.findByText("サインインを完了できませんでした")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/auth/callback");

    await userEvent.click(screen.getByRole("link", { name: "ウェルカム画面に戻る" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/welcome"));
  });
});

function householdsWithRole(myRole: string) {
  return { households: [{ id: "h1", name: "わたしの家", myRole, members: [] }] };
}

describe("商品の画面の権限", () => {
  const registered = { status: "registered", resident: { id: "r1", displayName: "たろう" } };

  it("閲覧者はホームに「商品を追加」「商品マスタ」が出ず、/products/new と /products は / へ戻される", async () => {
    const get = routedGet(registered, householdsWithRole("viewer"));
    const { router } = setup("/", get);
    expect(await screen.findByRole("heading", { name: "在庫" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "商品を追加" })).toBeNull();
    expect(screen.queryByRole("button", { name: "商品マスタ" })).toBeNull();

    await act(() => router.navigate({ to: "/products/new" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));

    await act(() => router.navigate({ to: "/products" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("編集者(member)は「商品を追加」は出るが「商品マスタ」は出ず、/products は / へ戻される", async () => {
    const get = routedGet(registered, householdsWithRole("member"));
    const { router } = setup("/", get);
    expect(await screen.findByRole("button", { name: "商品を追加" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "商品マスタ" })).toBeNull();

    await act(() => router.navigate({ to: "/products" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("オーナーは /products で商品マスタを開ける", async () => {
    const get = routedGet(registered, householdsWithRole("owner"));
    const { router } = setup("/products", get);
    expect(await screen.findByRole("heading", { name: "商品マスタ" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/products");
  });
});
