import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../api/client";
import { AppProviders } from "./AppProviders";
import type { Auth } from "./auth";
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

function setup(path: string, get: ReturnType<typeof vi.fn>, auth: Auth = fakeAuth()) {
  const api = { GET: get } as unknown as Api;
  const queryClient = new QueryClient();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <AppProviders api={api} auth={auth} queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { router, queryClient };
}

describe("起動分岐", () => {
  it("401 以外の失敗はウェルカム画面へ飛ばさずエラー画面を出し、再試行できる", async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(503, "internal", "unavailable"))
      .mockResolvedValue({ data: { status: "registered" } });
    const { router } = setup("/", get);

    expect(await screen.findByText("サーバーに接続できませんでした")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");

    await userEvent.click(screen.getByRole("button", { name: "再試行" }));

    expect(await screen.findByText("ホーム")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("ネットワーク失敗(ApiError 以外)もエラー画面になる", async () => {
    const get = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { router } = setup("/onboarding", get);

    expect(await screen.findByText("サーバーに接続できませんでした")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/onboarding");
  });

  it("データがある状態での再取得失敗では現在の画面を表示し続ける", async () => {
    const get = vi.fn().mockResolvedValueOnce({ data: { status: "registered" } });
    const { router, queryClient } = setup("/", get);
    expect(await screen.findByText("ホーム")).toBeTruthy();

    get.mockRejectedValue(new ApiError(500, "internal", "boom"));
    await act(() => queryClient.refetchQueries({ queryKey: ["session"] }));

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(screen.getByText("ホーム")).toBeTruthy();
    expect(screen.queryByText("サーバーに接続できませんでした")).toBeNull();
    expect(router.state.location.pathname).toBe("/");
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
