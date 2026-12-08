import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { AddProductPage } from "./AddProductPage";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));
// カメラは使えないので、開いている間は検出を起こすボタンだけを出す差し替えにする
vi.mock("../barcode/ScanDialog", () => ({
  ScanDialog: ({ open, onDetected }: { open: boolean; onDetected: (jan: string) => void }) =>
    open ? (
      <button type="button" onClick={() => onDetected("4901234567894")}>
        検出する
      </button>
    ) : null,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const tea = { id: "c1", jan: "4901234567894", name: "緑茶 500ml" };
const product = {
  id: "p1",
  householdId: "h1",
  name: "x",
  unit: "個",
  minimumStock: 1,
};

type Mocks = {
  get?: ReturnType<typeof vi.fn>;
  post?: ReturnType<typeof vi.fn>;
  queryClient?: QueryClient;
};

function setup({ get, post, queryClient }: Mocks = {}, initialJan?: string) {
  const getMock =
    get ??
    vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/catalog/items") {
        return { data: { items: [tea] } };
      }
      throw new ApiError(404, "not_found", "not found");
    });
  const postMock = post ?? vi.fn().mockResolvedValue({ data: product });
  const onDone = vi.fn();
  const api = { GET: getMock, POST: postMock } as unknown as Api;
  render(
    <QueryClientProvider client={queryClient ?? new QueryClient()}>
      <AppContextProvider api={api} auth={{ getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth}>
        <AddProductPage householdId="h1" onBack={vi.fn()} onDone={onDone} initialJan={initialJan} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get: getMock, post: postMock, onDone };
}

const archivedTea = { ...product, id: "p9", name: "昔の緑茶", jan: tea.jan, status: "archived" };

// 409 の後に引くアーカイブ済み一覧と、オーナーかどうかを決める世帯一覧を返す
function conflictGet(role: string, archived: unknown[]) {
  return vi.fn().mockImplementation(async (path: string) => {
    if (path === "/api/catalog/items") {
      return { data: { items: [tea] } };
    }
    if (path === "/api/households/{householdId}/products") {
      return { data: { products: archived } };
    }
    if (path === "/api/households") {
      return { data: { households: [{ id: "h1", name: "わたしの家", myRole: role, members: [] }] } };
    }
    if (path === "/api/session") {
      return { data: { status: "registered", resident: { id: "r1", displayName: "たろう" } } };
    }
    throw new ApiError(404, "not_found", "not found");
  });
}

const searchBox = () => screen.getByPlaceholderText("商品名 または JANコードで検索");

describe("AddProductPage", () => {
  it("名前を入力すると limit=20 で検索し、結果行と「世帯に追加」行を出す", async () => {
    const { get } = setup();
    await userEvent.type(searchBox(), "茶");
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();
    expect(screen.getByText("「茶」を世帯に追加")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/catalog/items", {
      params: { query: { q: "茶", limit: 20 } },
    });
  });

  it("JAN を入力すると名前検索はせず、照会行を出す。404 なら JAN 付きの独自追加フォームになる", async () => {
    const { get, post } = setup();
    await userEvent.type(searchBox(), "4901234567894");
    await userEvent.click(await screen.findByText("JANコード「4901234567894」で商品を探す"));
    expect(await screen.findByText("世帯に追加する")).toBeTruthy();
    expect(screen.getByText("4901234567894")).toBeTruthy();
    expect(get).not.toHaveBeenCalledWith("/api/catalog/items", expect.anything());

    await userEvent.type(screen.getByLabelText("商品名"), "麦茶");
    await userEvent.click(screen.getByRole("button", { name: "この世帯に追加する" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/households/{householdId}/products", {
        params: { path: { householdId: "h1" } },
        body: {
          name: "麦茶",
          unit: "個",
          minimumStock: 1,
          jan: "4901234567894",
        },
      }),
    );
  });

  it("JAN 照会がヒットすると採用フォームになる", async () => {
    const get = vi.fn().mockResolvedValue({ data: tea });
    setup({ get });
    await userEvent.type(searchBox(), "4901234567894");
    await userEvent.click(await screen.findByText("JANコード「4901234567894」で商品を探す"));
    expect(await screen.findByText("世帯に採用する")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/catalog/items/by-jan/{jan}", {
      params: { path: { jan: "4901234567894" } },
    });
  });

  it("Yahoo! のクレジットを規定のリンクで出す", () => {
    setup();
    const credit = screen.getByRole("link", { name: "Webサービス by Yahoo! JAPAN" });
    expect(credit.getAttribute("href")).toBe("https://developer.yahoo.co.jp/sitemap/");
  });

  it("結果行を選んで商品名・単位・最低在庫を変えて採用する", async () => {
    const { post, onDone } = setup();
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    expect(screen.getByText("世帯に採用する")).toBeTruthy();
    const name = screen.getByLabelText("商品名") as HTMLInputElement;
    expect(name.value).toBe("緑茶 500ml");
    await userEvent.clear(name);
    await userEvent.type(name, "緑茶");
    await userEvent.click(screen.getByRole("button", { name: "本" }));
    const min = screen.getByLabelText("最低在庫");
    await userEvent.clear(min);
    await userEvent.type(min, "2");
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/households/{householdId}/products/adoptions", {
        params: { path: { householdId: "h1" } },
        body: { catalogItemId: "c1", name: "緑茶", unit: "本", minimumStock: 2 },
      }),
    );
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(showNotice).toHaveBeenCalledWith("「緑茶」を追加しました");
  });

  it("初期在庫を入れて採用すると initialQuantity を送る", async () => {
    const { post } = setup();
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    const initial = screen.getByLabelText("初期在庫") as HTMLInputElement;
    expect(initial.value).toBe("0");
    await userEvent.clear(initial);
    await userEvent.type(initial, "3");
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/households/{householdId}/products/adoptions", {
        params: { path: { householdId: "h1" } },
        body: { catalogItemId: "c1", name: "緑茶 500ml", unit: "個", minimumStock: 1, initialQuantity: 3 },
      }),
    );
  });

  it("独自追加で初期在庫を入れると initialQuantity を送る", async () => {
    const { post } = setup();
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("「茶」を世帯に追加"));
    const initial = screen.getByLabelText("初期在庫");
    await userEvent.clear(initial);
    await userEvent.type(initial, "2");
    await userEvent.click(screen.getByRole("button", { name: "この世帯に追加する" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/households/{householdId}/products", {
        params: { path: { householdId: "h1" } },
        body: { name: "茶", unit: "個", minimumStock: 1, initialQuantity: 2 },
      }),
    );
  });

  it("追加すると在庫一覧と活動履歴を取り直す(初期在庫は活動履歴に補充として出る)", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["stocks", "h1"], []);
    queryClient.setQueryData(["activity", "h1"], []);
    setup({ queryClient });
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("「茶」を世帯に追加"));
    const initial = screen.getByLabelText("初期在庫");
    await userEvent.clear(initial);
    await userEvent.type(initial, "2");
    await userEvent.click(screen.getByRole("button", { name: "この世帯に追加する" }));
    await waitFor(() => expect(queryClient.getQueryState(["activity", "h1"])?.isInvalidated).toBe(true));
    expect(queryClient.getQueryState(["stocks", "h1"])?.isInvalidated).toBe(true);
  });

  it("初期在庫を入れたまま、アーカイブ済みの商品を在庫に戻すと、初期在庫は記録していないと伝える", async () => {
    const post = vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/products/{productId}/unarchive") {
        return {};
      }
      throw new ApiError(409, "conflict", "dup");
    });
    const { onDone } = setup({ get: conflictGet("owner", [archivedTea]), post });
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    const initial = screen.getByLabelText("初期在庫");
    await userEvent.clear(initial);
    await userEvent.type(initial, "3");
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    await userEvent.click(await screen.findByRole("button", { name: "在庫に戻す" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(showNotice).toHaveBeenLastCalledWith(
      "在庫に戻しました。初期在庫は記録していないので、補充から入れてください",
    );
  });

  it("初期在庫が不正なら送信できない", async () => {
    setup();
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("「茶」を世帯に追加"));
    const submit = () => screen.getByRole("button", { name: "この世帯に追加する" }) as HTMLButtonElement;
    const initial = screen.getByLabelText("初期在庫");
    await userEvent.clear(initial);
    expect(submit().disabled).toBe(true);
    await userEvent.type(initial, "-1");
    expect(submit().disabled).toBe(true);
    await userEvent.clear(initial);
    await userEvent.type(initial, "1000000");
    expect(submit().disabled).toBe(true);
  });

  it("検索欄は 60 文字までしか入らない", async () => {
    const { get } = setup();
    await userEvent.type(searchBox(), "茶".repeat(61));
    expect((searchBox() as HTMLInputElement).value).toBe("茶".repeat(60));
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith("/api/catalog/items", {
        params: { query: { q: "茶".repeat(60), limit: 20 } },
      }),
    );
  });

  it("409 で相手がアーカイブ済みでなければ通知を出し、フォームを残す", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { onDone } = setup({ get: conflictGet("owner", []), post });
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("このJANコードの商品はすでに在庫にあります。"),
    );
    expect(screen.getByText("世帯に採用する")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("409 で同じ JAN の商品がアーカイブ済みなら、オーナーには在庫に戻すよう誘導し、戻すと閉じる", async () => {
    const post = vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/products/{productId}/unarchive") {
        return {};
      }
      throw new ApiError(409, "conflict", "dup");
    });
    const { onDone } = setup({ get: conflictGet("owner", [archivedTea]), post });
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    expect(await screen.findByText("アーカイブした商品があります")).toBeTruthy();
    expect(
      screen.getByText(
        "同じJANコードの「昔の緑茶」がアーカイブされています。記録と設定はそのままに在庫へ戻せます。",
      ),
    ).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "在庫に戻す" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/products/{productId}/unarchive", {
        params: { path: { productId: "p9" } },
      }),
    );
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(showNotice).toHaveBeenCalledWith("在庫に戻しました");
  });

  it("409 で同じ JAN の商品がアーカイブ済みでも、オーナーでなければ戻すボタンを出さない", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    setup({ get: conflictGet("member", [archivedTea]), post });
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    expect(
      await screen.findByText(
        "同じJANコードの「昔の緑茶」がアーカイブされています。在庫に戻せるのはオーナーです。",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "在庫に戻す" })).toBeNull();
    expect(showNotice).not.toHaveBeenCalled();
  });

  it("商品名を空にすると送信ボタンが無効になる", async () => {
    setup();
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("「茶」を世帯に追加"));
    const name = screen.getByLabelText("商品名");
    expect(
      (
        screen.getByRole("button", {
          name: "この世帯に追加する",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    await userEvent.clear(name);
    expect(
      (
        screen.getByRole("button", {
          name: "この世帯に追加する",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("カメラで読み取ると、確認の行を押さなくても JAN で照会して採用フォームを出す", async () => {
    const get = vi.fn().mockImplementation(async (path: string) => {
      if (path === "/api/catalog/items/by-jan/{jan}") {
        return { data: tea };
      }
      throw new ApiError(404, "not_found", "not found");
    });
    setup({ get });
    await userEvent.click(screen.getByRole("button", { name: "バーコードを読み取る" }));
    await userEvent.click(await screen.findByRole("button", { name: "検出する" }));
    expect(await screen.findByDisplayValue("緑茶 500ml")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/catalog/items/by-jan/{jan}", {
      params: { path: { jan: "4901234567894" } },
    });
  });

  it("読み取った後に「検索に戻る」と、検索欄に JAN が残っている", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "バーコードを読み取る" }));
    await userEvent.click(await screen.findByRole("button", { name: "検出する" }));
    await userEvent.click(await screen.findByRole("button", { name: "検索に戻る" }));
    expect((searchBox() as HTMLInputElement).value).toBe("4901234567894");
  });

  it("initialJan があれば開いた時点で 1 回だけ照会し、見つからなければ JAN を引き継いだ独自追加フォームを出す", async () => {
    const { get } = setup({}, "4901234567894");
    expect(await screen.findByText("世帯に追加する")).toBeTruthy();
    expect(screen.getByText("4901234567894")).toBeTruthy();
    // 独自追加フォームの useJanConflict が /api/session を引くので、JAN の照会だけを数える
    const lookups = get.mock.calls.filter(([path]) => path === "/api/catalog/items/by-jan/{jan}");
    expect(lookups).toEqual([
      ["/api/catalog/items/by-jan/{jan}", { params: { path: { jan: "4901234567894" } } }],
    ]);
  });
});
