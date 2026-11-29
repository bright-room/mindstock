import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { ImageField } from "./ImageField";
import type { Product } from "./useProducts";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));
const prepareImage = vi.hoisted(() => vi.fn(async (file: File) => file as Blob));
vi.mock("./prepareImage", () => ({ prepareImage }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const bare: Product = { id: "p1", householdId: "h1", name: "緑茶", unit: "個", minimumStock: 2, status: "active" };
const withImage: Product = { ...bare, imageUrl: "https://img.example/p1.jpg" };
const stockOf = (product: Product) => ({ product, quantity: 1, status: "ok" });

// ダイアログと同じく、一覧キャッシュの最新の商品を ImageField へ渡す
function Harness() {
  const { data } = useQuery({
    queryKey: ["stocks", "h1"],
    queryFn: async (): Promise<ReturnType<typeof stockOf>[]> => [],
    staleTime: Infinity,
  });
  const product = data?.[0]?.product;
  return product === undefined ? null : <ImageField product={product} householdId="h1" />;
}

type Mocks = { put?: ReturnType<typeof vi.fn>; del?: ReturnType<typeof vi.fn> };

function setup(mocks: Mocks, initial: Product = bare) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["stocks", "h1"], [stockOf(initial)]);
  const api = { PUT: mocks.put, DELETE: mocks.del } as unknown as Api;
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={{} as Auth}>
        <Harness />
      </AppContextProvider>
    </QueryClientProvider>,
  );
}

const picture = new File(["x"], "a.png", { type: "image/png" });
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

describe("ImageField", () => {
  it("画像が無ければ説明と「画像を追加」を出す", () => {
    setup({});
    expect(screen.getByText("画像")).toBeTruthy();
    expect(screen.getByText("正方形がおすすめ。未設定ならアイコンを表示します。")).toBeTruthy();
    expect(screen.getByRole("button", { name: "画像を追加" })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("ファイルを選ぶと image を含む FormData で PUT し、成功後にプレビューを出す", async () => {
    const put = vi.fn().mockResolvedValue({ data: withImage });
    setup({ put });
    await userEvent.upload(fileInput(), picture);
    await waitFor(() => expect(put).toHaveBeenCalled());
    const [path, init] = put.mock.calls[0] as [string, { params: unknown; body: FormData }];
    expect(path).toBe("/api/products/{productId}/image");
    expect(init.params).toEqual({ path: { productId: "p1" } });
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.get("image")).toBeInstanceOf(File);
    const img = await screen.findByRole("img");
    expect(img.getAttribute("src")).toBe("https://img.example/p1.jpg");
    expect(screen.getByRole("button", { name: "画像を変更" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "削除" })).toBeTruthy();
  });

  it("400 なら「画像を読み込めませんでした」を通知する", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(400, "validation", "bad"));
    setup({ put });
    await userEvent.upload(fileInput(), picture);
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("画像を読み込めませんでした"));
  });

  it("縮小後も 8 MiB を超えるなら送信せず「画像を読み込めませんでした」を通知する", async () => {
    prepareImage.mockResolvedValueOnce(new Blob([new Uint8Array(8 * 1024 * 1024 + 1)]));
    const put = vi.fn();
    setup({ put });
    await userEvent.upload(fileInput(), picture);
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("画像を読み込めませんでした"));
    expect(put).not.toHaveBeenCalled();
  });

  it("それ以外の失敗は汎用エラーを通知する", async () => {
    const put = vi.fn().mockRejectedValue(new ApiError(500, "internal", "boom"));
    setup({ put });
    await userEvent.upload(fileInput(), picture);
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("エラーが発生しました"));
  });

  it("「削除」で DELETE を呼び、成功後にプレースホルダへ戻る", async () => {
    const del = vi.fn().mockResolvedValue({ data: bare });
    setup({ del }, withImage);
    expect(screen.getByRole("img").getAttribute("src")).toBe("https://img.example/p1.jpg");
    await userEvent.click(screen.getByRole("button", { name: "削除" }));
    await waitFor(() =>
      expect(del).toHaveBeenCalledWith("/api/products/{productId}/image", {
        params: { path: { productId: "p1" } },
      }),
    );
    expect(await screen.findByRole("button", { name: "画像を追加" })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("処理中はボタンを無効化する", async () => {
    const put = vi.fn().mockReturnValue(new Promise(() => {}));
    setup({ put });
    await userEvent.upload(fileInput(), picture);
    await waitFor(() => {
      const add = screen.getByRole("button", { name: "画像を追加" }) as HTMLButtonElement;
      expect(add.disabled).toBe(true);
    });
  });
});
