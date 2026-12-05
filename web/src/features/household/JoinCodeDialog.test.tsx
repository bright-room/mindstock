import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { JoinCodeDialog } from "./JoinCodeDialog";

afterEach(cleanup);

function setup(get: ReturnType<typeof vi.fn>, post: ReturnType<typeof vi.fn> = vi.fn()) {
  const api = { GET: get, POST: post } as unknown as Api;
  const onJoined = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppContextProvider api={api} auth={{} as Auth}>
        <JoinCodeDialog open onClose={vi.fn()} onJoined={onJoined} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { onJoined };
}

function joinButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "参加する" }) as HTMLButtonElement;
}

describe("JoinCodeDialog", () => {
  it("小文字で入力すると大文字コードでプレビューを取り、世帯名と権限を出す", async () => {
    const get = vi.fn().mockResolvedValue({
      data: { householdName: "わたしの家", role: "member" },
    });
    setup(get);
    await userEvent.type(screen.getByLabelText("招待コード"), "k7m2pq");
    expect(await screen.findByText("わたしの家")).toBeTruthy();
    expect(screen.getByText("権限：編集できる")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/invitations/{code}", {
      params: { path: { code: "K7M2PQ" } },
    });
    expect(joinButton().disabled).toBe(false);
  });

  it("前後に空白のあるコードを貼り付けても正規化してプレビューを取る", async () => {
    const get = vi.fn().mockResolvedValue({ data: { householdName: "実家", role: "member" } });
    setup(get);
    await userEvent.click(screen.getByLabelText("招待コード"));
    await userEvent.paste(" k7m2pq ");
    expect(await screen.findByText("実家")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/invitations/{code}", {
      params: { path: { code: "K7M2PQ" } },
    });
  });

  it("409 では無効の文言を出し、参加するは disabled のまま", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "revoked"));
    setup(get);
    await userEvent.type(screen.getByLabelText("招待コード"), "k7m2pq");
    expect(await screen.findByText("この招待コードは無効です")).toBeTruthy();
    expect(joinButton().disabled).toBe(true);
  });

  it("429 では試行回数の文言を出し、参加するは disabled のまま", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError(429, "too_many_requests", "too many"));
    setup(get);
    await userEvent.type(screen.getByLabelText("招待コード"), "k7m2pq");
    expect(
      await screen.findByText("試行回数が多すぎます。しばらくしてからやり直してください"),
    ).toBeTruthy();
    expect(joinButton().disabled).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("参加すると POST join を呼び、世帯を onJoined に渡す", async () => {
    const get = vi.fn().mockResolvedValue({ data: { householdName: "実家", role: "viewer" } });
    const household = { id: "h1", name: "実家", myRole: "viewer", members: [] };
    const post = vi.fn().mockResolvedValue({ data: household });
    const { onJoined } = setup(get, post);
    await userEvent.type(screen.getByLabelText("招待コード"), "K7M2PQ");
    await screen.findByText("実家");
    await userEvent.click(joinButton());
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith(household));
    expect(post).toHaveBeenCalledWith("/api/invitations/{code}/join", {
      params: { path: { code: "K7M2PQ" } },
    });
  });

  it("閉じて開き直すと入力が空に戻る", async () => {
    const get = vi.fn().mockResolvedValue({ data: { householdName: "実家", role: "member" } });
    const api = { GET: get, POST: vi.fn() } as unknown as Api;
    const tree = (open: boolean) => (
      <QueryClientProvider client={client}>
        <AppContextProvider api={api} auth={{} as Auth}>
          <JoinCodeDialog open={open} onClose={vi.fn()} onJoined={vi.fn()} />
        </AppContextProvider>
      </QueryClientProvider>
    );
    const client = new QueryClient();
    const { rerender } = render(tree(true));
    await userEvent.type(screen.getByLabelText("招待コード"), "k7m2pq");
    expect((screen.getByLabelText("招待コード") as HTMLInputElement).value).toBe("K7M2PQ");
    rerender(tree(false));
    await waitFor(() => expect(screen.queryByLabelText("招待コード")).toBeNull());
    rerender(tree(true));
    expect((screen.getByLabelText("招待コード") as HTMLInputElement).value).toBe("");
  });
});
