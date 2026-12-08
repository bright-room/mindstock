import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { ApiError, type Api } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import type { Stock } from "../stock/stockLabels";
import { prepareImage } from "./prepareImage";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type Product = components["schemas"]["Product"];
type AddCustomProductRequest = components["schemas"]["AddCustomProductRequest"];
type AdoptProductRequest = components["schemas"]["AdoptProductRequest"];

async function fetchArchivedProducts(api: Api, householdId: string): Promise<Product[]> {
  const { data } = await api.GET("/api/households/{householdId}/products", {
    params: { path: { householdId }, query: { status: "archived" } },
  });
  if (data === undefined) {
    throw new Error("empty response");
  }
  return data.products;
}

export function useArchivedProducts(householdId: string): UseQueryResult<Product[]> {
  const { api } = useApp();
  return useQuery({
    queryKey: ["products", householdId, "archived"],
    queryFn: () => fetchArchivedProducts(api, householdId),
  });
}

// JAN の重複(409)のとき、同じ JAN のアーカイブ済み商品を探す。無い・取得に失敗したときは null。
export function useFindArchivedByJan(householdId: string): (jan: string) => Promise<Product | null> {
  const { api } = useApp();
  const queryClient = useQueryClient();
  return async (jan) => {
    try {
      const products = await queryClient.fetchQuery({
        queryKey: ["products", householdId, "archived"],
        queryFn: () => fetchArchivedProducts(api, householdId),
        staleTime: 0,
        // 失敗したらすぐ従来の通知に戻す
        retry: false,
      });
      return products.find((p) => p.jan === jan) ?? null;
    } catch {
      return null;
    }
  };
}

export function useAddCustomProduct(
  householdId: string,
): UseMutationResult<Product, Error, AddCustomProductRequest> {
  const { api } = useApp();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: AddCustomProductRequest): Promise<Product> => {
      const { data } = await api.POST("/api/households/{householdId}/products", {
        params: { path: { householdId } },
        body,
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: () => invalidateAdded(queryClient, householdId),
  });
}

export function useAdoptProduct(
  householdId: string,
): UseMutationResult<Product, Error, AdoptProductRequest> {
  const { api } = useApp();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: AdoptProductRequest): Promise<Product> => {
      const { data } = await api.POST("/api/households/{householdId}/products/adoptions", {
        params: { path: { householdId } },
        body,
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: () => invalidateAdded(queryClient, householdId),
  });
}

// 追加した商品は在庫一覧に、初期在庫を入れたときは活動履歴にも補充として出る。
async function invalidateAdded(queryClient: QueryClient, householdId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["stocks", householdId] }),
    queryClient.invalidateQueries({ queryKey: ["activity", householdId] }),
  ]);
}

type ChangeProductSettings = {
  productId: string;
  name: string;
  // null なら JAN なしにする
  jan: string | null;
  unit: string;
  minimumStock: number;
};

// 成功したら更新後の商品で在庫一覧キャッシュの該当行を差し替える。
export function useChangeProductSettings(
  householdId: string,
): UseMutationResult<Product, Error, ChangeProductSettings> {
  const { api } = useApp();
  const queryClient = useQueryClient();
  const updateCache = useUpdateProductCache(householdId);
  return useMutation({
    mutationFn: async ({ productId, name, jan, unit, minimumStock }): Promise<Product> => {
      const { data } = await api.PUT("/api/products/{productId}/settings", {
        params: { path: { productId } },
        body: { name, unit, minimumStock, ...(jan === null ? {} : { jan }) },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: async (product) => {
      updateCache(product);
      // status / need は最低在庫からサーバで算出されるため、行の差し替えに加えて取り直す
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stocks", householdId] }),
        queryClient.invalidateQueries({ queryKey: ["activity", householdId] }),
      ]);
    },
  });
}

// 選んだ画像を縮小して送り、成功したら更新後の商品で在庫一覧キャッシュを差し替える。
export function useUploadProductImage(
  householdId: string,
): UseMutationResult<Product, Error, { productId: string; file: File }> {
  const { api } = useApp();
  const updateCache = useUpdateProductCache(householdId);
  return useMutation({
    mutationFn: async ({ productId, file }): Promise<Product> => {
      const image = await prepareImage(file);
      // 縮小できず上限を超える原ファイルは、サーバに途中で切られる前に送らない
      if (image.size > MAX_IMAGE_BYTES) {
        throw new ApiError(400, "validation", "image too large");
      }
      const form = new FormData();
      form.append("image", image, "image.jpg");
      const { data } = await api.PUT("/api/products/{productId}/image", {
        params: { path: { productId } },
        // multipart は FormData をそのまま渡す(生成型は { image: string })
        body: form as unknown as { image: string },
        bodySerializer: (body) => body as unknown as FormData,
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: updateCache,
  });
}

export function useRemoveProductImage(
  householdId: string,
): UseMutationResult<Product, Error, string> {
  const { api } = useApp();
  const updateCache = useUpdateProductCache(householdId);
  return useMutation({
    mutationFn: async (productId: string): Promise<Product> => {
      const { data } = await api.DELETE("/api/products/{productId}/image", {
        params: { path: { productId } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: updateCache,
  });
}

// 1 件の Product で在庫一覧キャッシュの該当行の product を差し替える。
export function useUpdateProductCache(householdId: string): (product: Product) => void {
  const queryClient = useQueryClient();
  return (product) => {
    queryClient.setQueryData<Stock[]>(["stocks", householdId], (old) =>
      old?.map((stock) => (stock.product.id === product.id ? { ...stock, product } : stock)),
    );
  };
}

// アーカイブ・復元の後は、在庫一覧とアーカイブ済み一覧と活動履歴を取り直す。
function useInvalidateArchive(householdId: string): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["stocks", householdId] }),
      queryClient.invalidateQueries({ queryKey: ["products", householdId] }),
      queryClient.invalidateQueries({ queryKey: ["activity", householdId] }),
    ]);
  };
}

export function useArchiveProduct(householdId: string): UseMutationResult<void, Error, string> {
  const { api } = useApp();
  const invalidate = useInvalidateArchive(householdId);
  return useMutation({
    mutationFn: async (productId: string): Promise<void> => {
      await api.POST("/api/products/{productId}/archive", {
        params: { path: { productId } },
      });
    },
    onSuccess: invalidate,
  });
}

export function useUnarchiveProduct(householdId: string): UseMutationResult<void, Error, string> {
  const { api } = useApp();
  const invalidate = useInvalidateArchive(householdId);
  return useMutation({
    mutationFn: async (productId: string): Promise<void> => {
      await api.POST("/api/products/{productId}/unarchive", {
        params: { path: { productId } },
      });
    },
    onSuccess: invalidate,
  });
}
