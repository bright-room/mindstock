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
};

function setup({ get, post }: Mocks = {}) {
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
    <QueryClientProvider client={new QueryClient()}>
      <AppContextProvider api={api} auth={{} as Auth}>
        <AddProductPage householdId="h1" onBack={vi.fn()} onDone={onDone} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get: getMock, post: postMock, onDone };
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

  it("409 なら通知を出し、フォームを残す", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "dup"));
    const { onDone } = setup({ post });
    await userEvent.type(searchBox(), "茶");
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    await userEvent.click(screen.getByRole("button", { name: "この世帯に採用する" }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("このJANコードの商品はすでに在庫にあります。"),
    );
    expect(screen.getByText("世帯に採用する")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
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
});
