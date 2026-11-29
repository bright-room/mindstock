import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";

export type Product = components["schemas"]["Product"];
type AddCustomProductRequest = components["schemas"]["AddCustomProductRequest"];
type AdoptProductRequest = components["schemas"]["AdoptProductRequest"];

export function useProducts(householdId: string): UseQueryResult<Product[]> {
  const { api } = useApp();
  return useQuery({
    queryKey: ["products", householdId],
    queryFn: async (): Promise<Product[]> => {
      const { data } = await api.GET("/api/households/{householdId}/products", {
        params: { path: { householdId } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.products;
    },
  });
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products", householdId] }),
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products", householdId] }),
  });
}

// 1 件の Product で一覧キャッシュの該当行を差し替える。
export function useUpdateProductCache(householdId: string): (product: Product) => void {
  const queryClient = useQueryClient();
  return (product) => {
    queryClient.setQueryData<Product[]>(["products", householdId], (old) =>
      old?.map((existing) => (existing.id === product.id ? product : existing)),
    );
  };
}
