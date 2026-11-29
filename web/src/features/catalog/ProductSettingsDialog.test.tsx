import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { ProductSettingsDialog } from "./ProductSettingsDialog";
import type { Product } from "./useProducts";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const product: Product = {
  id: "p1",
  householdId: "h1",
  name: "緑茶 500ml",
  unit: "個",
  minimumStock: 2,
  status: "active",
};

function setup(put?: ReturnType<typeof vi.fn>) {
  const putMock =
    put ?? vi.fn().mockResolvedValue({ data: { ...product, unit: "本", minimumStock: 3 } });
  const onClose = vi.fn();
  const queryClient = new QueryClient();
  queryClient.setQueryData(["products", "h1"], [product]);
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const api = { PUT: putMock } as unknown as Api;
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={{} as Auth}>
        <ProductSettingsDialog open product={product} householdId="h1" onClose={onClose} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { put: putMock, onClose, queryClient, invalidate };
}

const saveButton = () => screen.getByRole("button", { name: "変更を保存" }) as HTMLButtonElement;

describe("ProductSettingsDialog", () => {
  it("商品名は読み取り専用で、変更なしでは保存できない", () => {
    setup();
    expect(screen.getByText("商品マスタの編集")).toBeTruthy();
    const name = screen.getByLabelText("商品名") as HTMLInputElement;
    expect(name.value).toBe("緑茶 500ml");
    expect(name.readOnly).toBe(true);
    expect(screen.getByText("商品名は変更できません。")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it("単位と最低在庫を変えて保存すると 1 回の PUT で送り、一覧キャッシュへ反映して閉じる", async () => {
    const { put, onClose, queryClient } = setup();
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    const min = screen.getByLabelText("最低在庫");
    await userEvent.clear(min);
    await userEvent.type(min, "3");
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/settings", {
        params: { path: { productId: "p1" } },
        body: { unit: "本", minimumStock: 3 },
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(queryClient.getQueryData<Product[]>(["products", "h1"])).toEqual([
      { ...product, unit: "本", minimumStock: 3 },
    ]);
  });

  it("開いたまま product が画像付きに差し替わるとプレビューが出て、入力中の単位は保たれる", async () => {
    const queryClient = new QueryClient();
    const api = { PUT: vi.fn() } as unknown as Api;
    const view = (p: Product) => (
      <QueryClientProvider client={queryClient}>
        <AppContextProvider api={api} auth={{} as Auth}>
          <ProductSettingsDialog open product={p} householdId="h1" onClose={vi.fn()} />
        </AppContextProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(view(product));
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    expect(screen.queryByRole("img")).toBeNull();

    rerender(view({ ...product, imageUrl: "https://img.example/p1.jpg" }));

    expect(screen.getByRole("img").getAttribute("src")).toBe("https://img.example/p1.jpg");
    expect(screen.getByRole("button", { name: "画像を変更" })).toBeTruthy();
    expect(saveButton().disabled).toBe(false);
  });

  it("最低在庫が -1 だと保存できない", async () => {
    setup();
    const min = screen.getByLabelText("最低在庫");
    await userEvent.clear(min);
    await userEvent.type(min, "-1");
    expect(saveButton().disabled).toBe(true);
  });

  it("単位を空にすると保存できない", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "その他(自由入力)" }));
    expect(saveButton().disabled).toBe(true);
  });

  it("404 なら通知して閉じ、一覧を取り直す", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "gone"));
    const { onClose, invalidate } = setup(put);
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    await userEvent.click(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(showNotice).toHaveBeenCalledWith("この商品は見つかりませんでした");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["products", "h1"] });
  });

  it("その他の失敗は通知してダイアログを残す", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(500, "internal", "boom"));
    const { onClose } = setup(put);
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    await userEvent.click(saveButton());
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("エラーが発生しました"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
