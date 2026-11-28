import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { OnboardingNamePage } from "./OnboardingNamePage";

afterEach(cleanup);

function setup(post: ReturnType<typeof vi.fn>) {
  const api = { POST: post } as unknown as Api;
  const auth = {} as Auth;
  const onRegistered = vi.fn();
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={auth}>
        <OnboardingNamePage onRegistered={onRegistered} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { onRegistered, invalidate };
}

describe("OnboardingNamePage", () => {
  it("空白だけでは送信ボタンが disabled", async () => {
    setup(vi.fn());
    await userEvent.type(screen.getByLabelText("表示名"), "   ");
    expect((screen.getByRole("button", { name: "はじめる" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("入力して送信すると POST /api/residents が呼ばれる", async () => {
    const post = vi.fn().mockResolvedValue({ data: { id: "1", displayName: "たろう" } });
    const { onRegistered } = setup(post);
    await userEvent.type(screen.getByLabelText("表示名"), "たろう");
    await userEvent.click(screen.getByRole("button", { name: "はじめる" }));
    await waitFor(() => expect(onRegistered).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith("/api/residents", { body: { displayName: "たろう" } });
  });

  it("409 で Snackbar に文言が出る", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    setup(post);
    await userEvent.type(screen.getByLabelText("表示名"), "たろう");
    await userEvent.click(screen.getByRole("button", { name: "はじめる" }));
    expect(await screen.findByText("すでに登録されています")).toBeTruthy();
  });

  it("409 ならセッションを再取得させる(登録済みならホームへ振り分け直すため)", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { invalidate, onRegistered } = setup(post);
    await userEvent.type(screen.getByLabelText("表示名"), "たろう");
    await userEvent.click(screen.getByRole("button", { name: "はじめる" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["session"] }));
    expect(onRegistered).not.toHaveBeenCalled();
  });

  it("409 以外の失敗ではセッションを再取得しない", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(500, "internal", "x"));
    const { invalidate } = setup(post);
    await userEvent.type(screen.getByLabelText("表示名"), "たろう");
    await userEvent.click(screen.getByRole("button", { name: "はじめる" }));
    expect(await screen.findByText("登録に失敗しました")).toBeTruthy();
    expect(invalidate).not.toHaveBeenCalled();
  });
});
