import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { ACTIVE_HOUSEHOLD_KEY } from "../household/activeHousehold";
import { NoticeHost } from "../../app/NoticeHost";
import { clearNotice } from "../../app/notice";
import { OnboardingPage } from "./OnboardingPage";

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearNotice();
});

function setup(post: ReturnType<typeof vi.fn>) {
  const api = { POST: post } as unknown as Api;
  const auth = {} as Auth;
  const onFinished = vi.fn();
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={auth}>
        <OnboardingPage onFinished={onFinished} />
        <NoticeHost />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { onFinished, invalidate };
}

async function click(name: string) {
  await userEvent.click(screen.getByRole("button", { name }));
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

// ようこそ → 表示名を入力 → 世帯名(未指定ならスキップ)→ 確認 まで進める。
async function goToConfirm(displayName: string, householdName?: string) {
  await click("はじめる");
  await userEvent.type(screen.getByLabelText("表示名"), displayName);
  await click("次へ");
  if (householdName === undefined) {
    await click("あとで設定する（スキップ）");
  } else {
    await userEvent.type(screen.getByLabelText("世帯名"), householdName);
    await click("確認する");
  }
}

describe("OnboardingPage", () => {
  it("ようこそから始まり、進捗が 1 / 4 と出る", () => {
    setup(vi.fn());
    expect(screen.getByText("ようこそ、mindstock へ")).toBeTruthy();
    expect(screen.getByText("1 / 4")).toBeTruthy();
  });

  it("空白だけの表示名では次へが disabled", async () => {
    setup(vi.fn());
    await click("はじめる");
    await userEvent.type(screen.getByLabelText("表示名"), "   ");
    expect(button("次へ").disabled).toBe(true);
  });

  it("世帯名が 31 文字なら確認するが disabled", async () => {
    setup(vi.fn());
    await click("はじめる");
    await userEvent.type(screen.getByLabelText("表示名"), "たろう");
    await click("次へ");
    await userEvent.type(screen.getByLabelText("世帯名"), "あ".repeat(31));
    expect(button("確認する").disabled).toBe(true);
  });

  it("確認画面の修正するで前のステップへ戻る", async () => {
    setup(vi.fn());
    await goToConfirm("たろう");
    expect(screen.getByText("この内容で始めます")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    await click("修正する");
    expect(screen.getByText("世帯に名前をつけましょう")).toBeTruthy();
  });

  it("世帯名ありで確定すると、登録 → 世帯作成の順に呼び onFinished('/') する", async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "r1", displayName: "たろう" } })
      .mockResolvedValueOnce({ data: { id: "h1", name: "田中家", role: "owner" } });
    const { onFinished, invalidate } = setup(post);
    await goToConfirm("たろう", "田中家");
    await click("mindstock を始める");
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith("/"));
    expect(post.mock.calls).toEqual([
      ["/api/residents", { body: { displayName: "たろう" } }],
      ["/api/households", { body: { name: "田中家" } }],
    ]);
    expect(localStorage.getItem(ACTIVE_HOUSEHOLD_KEY)).toBe("h1");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["session"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] });
  });

  it("スキップして確定すると世帯は作らず onFinished('/need-household') する", async () => {
    const post = vi.fn().mockResolvedValue({ data: { id: "r1", displayName: "たろう" } });
    const { onFinished } = setup(post);
    await goToConfirm("たろう");
    await click("mindstock を始める");
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith("/need-household"));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/residents", { body: { displayName: "たろう" } });
  });

  it("登録は成功・世帯作成が 500 なら通知して /need-household へ(登録は 1 回だけ)", async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "r1", displayName: "たろう" } })
      .mockRejectedValueOnce(new ApiError(500, "internal", "x"));
    const { onFinished } = setup(post);
    await goToConfirm("たろう", "田中家");
    await click("mindstock を始める");
    expect(await screen.findByText("世帯を作成できませんでした")).toBeTruthy();
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith("/need-household"));
    expect(post.mock.calls.filter(([path]) => path === "/api/residents")).toHaveLength(1);
  });

  it("409 で Snackbar に文言が出て、確定はしない", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { onFinished } = setup(post);
    await goToConfirm("たろう");
    await click("mindstock を始める");
    expect(await screen.findByText("すでに登録されています")).toBeTruthy();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("409 ならセッションを再取得させる(登録済みならホームへ振り分け直すため)", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { invalidate, onFinished } = setup(post);
    await goToConfirm("たろう");
    await click("mindstock を始める");
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["session"] }));
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("409 以外の失敗ではセッションを再取得しない", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(500, "internal", "x"));
    const { invalidate } = setup(post);
    await goToConfirm("たろう");
    await click("mindstock を始める");
    expect(await screen.findByText("登録に失敗しました")).toBeTruthy();
    expect(invalidate).not.toHaveBeenCalled();
  });
});
