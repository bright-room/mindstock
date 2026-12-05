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

const stockOf = (quantity: number) => ({ product, quantity, status: "ok" });

function setup(
  put?: ReturnType<typeof vi.fn>,
  options: {
    quantity?: number;
    post?: ReturnType<typeof vi.fn>;
    get?: ReturnType<typeof vi.fn>;
    onArchived?: () => void;
  } = {},
) {
  const putMock =
    put ?? vi.fn().mockResolvedValue({ data: { ...product, unit: "本", minimumStock: 3 } });
  const onClose = vi.fn();
  const queryClient = new QueryClient();
  queryClient.setQueryData(["stocks", "h1"], [stockOf(options.quantity ?? 1)]);
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const postMock = options.post ?? vi.fn().mockResolvedValue({});
  const api = { PUT: putMock, POST: postMock, GET: options.get ?? vi.fn() } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={auth}>
        <ProductSettingsDialog
          open
          product={product}
          quantity={options.quantity ?? 1}
          householdId="h1"
          onClose={onClose}
          onArchived={options.onArchived}
        />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { put: putMock, post: postMock, onClose, queryClient, invalidate };
}

// オーナーの世帯と、409 の後に引くアーカイブ済み一覧を返す
function archivedGet(archived: unknown[]) {
  return vi.fn().mockImplementation(async (path: string) => {
    if (path === "/api/households/{householdId}/products") {
      return { data: { products: archived } };
    }
    if (path === "/api/households") {
      return { data: { households: [{ id: "h1", name: "わたしの家", myRole: "owner", members: [] }] } };
    }
    return { data: { status: "registered", resident: { id: "r1", displayName: "たろう" } } };
  });
}

const saveButton = () => screen.getByRole("button", { name: "変更を保存" }) as HTMLButtonElement;

describe("ProductSettingsDialog", () => {
  it("変更なしでは保存できない", () => {
    setup();
    expect(screen.getByText("商品マスタの編集")).toBeTruthy();
    const name = screen.getByLabelText("商品名") as HTMLInputElement;
    expect(name.value).toBe("緑茶 500ml");
    expect(saveButton().disabled).toBe(true);
  });

  it("商品名を変えて保存すると PUT で送る。空の名前では保存できない", async () => {
    const { put } = setup();
    const name = screen.getByLabelText("商品名");
    await userEvent.clear(name);
    expect(saveButton().disabled).toBe(true);
    await userEvent.type(name, "緑茶");
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/settings", {
        params: { path: { productId: "p1" } },
        body: { name: "緑茶", unit: "個", minimumStock: 2 },
      }),
    );
  });

  it("単位と最低在庫を変えて保存すると 1 回の PUT で送り、一覧キャッシュへ反映して閉じる", async () => {
    const { put, onClose, queryClient, invalidate } = setup();
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    const min = screen.getByLabelText("最低在庫");
    await userEvent.clear(min);
    await userEvent.type(min, "3");
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/settings", {
        params: { path: { productId: "p1" } },
        body: { name: "緑茶 500ml", unit: "本", minimumStock: 3 },
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(queryClient.getQueryData(["stocks", "h1"])).toEqual([
      { ...stockOf(1), product: { ...product, unit: "本", minimumStock: 3 } },
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
  });

  it("開いたまま product が画像付きに差し替わるとプレビューが出て、入力中の単位は保たれる", async () => {
    const queryClient = new QueryClient();
    const api = { PUT: vi.fn() } as unknown as Api;
    const view = (p: Product) => (
      <QueryClientProvider client={queryClient}>
        <AppContextProvider api={api} auth={{} as Auth}>
          <ProductSettingsDialog open product={p} quantity={1} householdId="h1" onClose={vi.fn()} />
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

  it("JAN を付けて保存すると PUT の本文に jan を入れる。正しくない JAN では保存できない", async () => {
    const { put } = setup();
    const jan = screen.getByLabelText("JANコード");
    await userEvent.type(jan, "490123");
    expect(screen.queryByText("JANコードが正しくありません")).toBeNull();
    expect(saveButton().disabled).toBe(true);
    await userEvent.type(jan, "4567890");
    expect(screen.getByText("JANコードが正しくありません")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    await userEvent.clear(jan);
    await userEvent.type(jan, " 4901234567894 ");
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/settings", {
        params: { path: { productId: "p1" } },
        body: { name: "緑茶 500ml", unit: "個", minimumStock: 2, jan: "4901234567894" },
      }),
    );
  });

  it("JAN を空にして保存すると jan を省いて送る", async () => {
    const put = vi.fn().mockResolvedValue({ data: product });
    const queryClient = new QueryClient();
    const api = { PUT: put } as unknown as Api;
    render(
      <QueryClientProvider client={queryClient}>
        <AppContextProvider api={api} auth={{} as Auth}>
          <ProductSettingsDialog
            open
            product={{ ...product, jan: "4901234567894" }}
            quantity={1}
            householdId="h1"
            onClose={vi.fn()}
          />
        </AppContextProvider>
      </QueryClientProvider>,
    );
    const jan = screen.getByLabelText("JANコード") as HTMLInputElement;
    expect(jan.value).toBe("4901234567894");
    expect(saveButton().disabled).toBe(true);
    await userEvent.clear(jan);
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/settings", {
        params: { path: { productId: "p1" } },
        body: { name: "緑茶 500ml", unit: "個", minimumStock: 2 },
      }),
    );
  });

  it("JAN が世帯で重なる 409 なら通知してダイアログを残す", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { onClose } = setup(put, { get: archivedGet([]) });
    await userEvent.type(screen.getByLabelText("JANコード"), "4901234567894");
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("このJANコードの商品はすでに在庫にあります。"),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("JAN が重なる相手がアーカイブ済みなら在庫に戻すよう誘導し、戻しても設定ダイアログと入力は残す", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { post, onClose } = setup(put, {
      get: archivedGet([{ ...product, id: "p9", name: "昔の緑茶", jan: "4901234567894", status: "archived" }]),
    });
    await userEvent.type(screen.getByLabelText("JANコード"), "4901234567894");
    await userEvent.click(saveButton());
    expect(await screen.findByText("アーカイブした商品があります")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "在庫に戻す" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/products/{productId}/unarchive", {
        params: { path: { productId: "p9" } },
      }),
    );
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("在庫に戻しました"));
    await waitFor(() => expect(screen.queryByText("アーカイブした商品があります")).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText("JANコード") as HTMLInputElement).value).toBe("4901234567894");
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
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
  });

  it("その他の失敗は通知してダイアログを残す", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(500, "internal", "boom"));
    const { onClose } = setup(put);
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    await userEvent.click(saveButton());
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("エラーが発生しました"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("在庫が残っているとアーカイブできず、理由を出す", () => {
    setup(undefined, { quantity: 2 });
    expect(
      (screen.getByRole("button", { name: "この商品をアーカイブ" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByText(
        "在庫が 2個 残っています。アーカイブは在庫が 0個 のときだけできます。先に使い切ってください。",
      ),
    ).toBeTruthy();
  });

  it("在庫 0 なら押すと archive を POST し、通知して閉じ、在庫とアーカイブ一覧を取り直す", async () => {
    const onArchived = vi.fn();
    const { post, onClose, invalidate } = setup(undefined, { quantity: 0, onArchived });
    expect(screen.getByText(/在庫一覧・買い物リストから外れますが/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "この商品をアーカイブ" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/products/{productId}/archive", {
        params: { path: { productId: "p1" } },
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onArchived).toHaveBeenCalled();
    expect(showNotice).toHaveBeenCalledWith("アーカイブしました");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["products", "h1"] });
  });

  it("アーカイブが 409 なら通知してダイアログを残し、在庫を取り直す", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "stock"));
    const { onClose, invalidate } = setup(undefined, { quantity: 0, post });
    await userEvent.click(screen.getByRole("button", { name: "この商品をアーカイブ" }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("在庫が残っているためアーカイブできません"),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(onClose).not.toHaveBeenCalled();
  });
});
