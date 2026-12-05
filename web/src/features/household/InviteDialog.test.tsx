import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import type { Household } from "./activeHousehold";
import { InviteDialog } from "./InviteDialog";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const household: Household = {
  id: "h1",
  name: "わたしの家",
  myRole: "owner",
  members: [{ residentId: "r1", displayName: "たろう", role: "owner" }],
};

function setup(invitations: { code: string; role: "member" | "viewer" }[]) {
  const get = vi.fn().mockResolvedValue({ data: { invitations } });
  const post = vi.fn().mockResolvedValue({ data: { code: "NEW234", role: "viewer" } });
  const del = vi.fn().mockResolvedValue({});
  const api = { GET: get, POST: post, DELETE: del } as unknown as Api;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppContextProvider api={api} auth={{} as Auth}>
        <InviteDialog open household={household} onClose={vi.fn()} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get, post, del };
}

describe("InviteDialog", () => {
  it("説明に世帯名を出し、0 件なら空の案内と「招待コードを発行」を出す", async () => {
    setup([]);
    expect(await screen.findByText("まだ招待コードがありません")).toBeTruthy();
    expect(screen.getByRole("button", { name: "招待コードを発行" })).toBeTruthy();
    expect(
      screen.getByText(
        "「わたしの家」に招待して、在庫を一緒に管理しましょう。コードを送るだけです。",
      ),
    ).toBeTruthy();
  });

  it("閲覧のみを選んで発行すると POST し、一覧を再取得する", async () => {
    const { get, post } = setup([]);
    await screen.findByText("まだ招待コードがありません");
    await userEvent.click(screen.getByRole("radio", { name: /閲覧のみ/ }));
    await userEvent.click(screen.getByRole("button", { name: "招待コードを発行" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/households/{householdId}/invitations", {
        params: { path: { householdId: "h1" } },
        body: { role: "viewer" },
      }),
    );
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });

  it("1 件以上なら「新しいコード」で、コード・何度でも使えますを出す", async () => {
    setup([{ code: "ABC234", role: "member" }]);
    expect(await screen.findByText("ABC234")).toBeTruthy();
    expect(screen.getByText("何度でも使えます")).toBeTruthy();
    expect(screen.getByRole("button", { name: "新しいコード" })).toBeTruthy();
  });

  it("コピーで clipboard に書き込み、通知する", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    setup([{ code: "ABC234", role: "member" }]);
    await userEvent.click(await screen.findByRole("button", { name: "コードをコピー" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ABC234"));
    expect(showNotice).toHaveBeenCalledWith("コピーしました");
  });

  it("失効すると DELETE し、一覧を再取得する", async () => {
    const { get, del } = setup([{ code: "ABC234", role: "member" }]);
    await userEvent.click(await screen.findByRole("button", { name: "失効する" }));
    await waitFor(() =>
      expect(del).toHaveBeenCalledWith("/api/households/{householdId}/invitations/{code}", {
        params: { path: { householdId: "h1", code: "ABC234" } },
      }),
    );
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });

  it("一覧を取得できなければエラーを出し、再試行で取り直す", async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue({ data: { invitations: [{ code: "ABC234", role: "member" }] } });
    const api = { GET: get } as unknown as Api;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppContextProvider api={api} auth={{} as Auth}>
          <InviteDialog open household={household} onClose={vi.fn()} />
        </AppContextProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("招待コードを読み込めませんでした")).toBeTruthy();
    expect(screen.queryByText("まだ招待コードがありません")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(await screen.findByText("ABC234")).toBeTruthy();
    expect(screen.queryByText("招待コードを読み込めませんでした")).toBeNull();
  });
});
