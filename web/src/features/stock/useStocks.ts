import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import type { Stock } from "./stockLabels";

export type { Stock };
export type Movement = components["schemas"]["Movement"];
export type MoveRequest = components["schemas"]["MoveRequest"];
export type CorrectionRequest = components["schemas"]["CorrectionRequest"];

export function useStocks(householdId: string): UseQueryResult<Stock[]> {
  const { api } = useApp();
  return useQuery({
    queryKey: ["stocks", householdId],
    queryFn: async (): Promise<Stock[]> => {
      const { data } = await api.GET("/api/households/{householdId}/stocks", {
        params: { path: { householdId } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.stocks;
    },
  });
}

export function useMovements(householdId: string, productId: string): UseQueryResult<Movement[]> {
  const { api } = useApp();
  return useQuery({
    queryKey: ["movements", householdId, productId],
    queryFn: async (): Promise<Movement[]> => {
      const { data } = await api.GET("/api/products/{productId}/movements", {
        params: { path: { productId } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.movements;
    },
  });
}

// 補充・消費・訂正の後は、在庫一覧と対象商品の履歴と活動履歴を取り直す。
export function useInvalidateStock(householdId: string, productId: string): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["stocks", householdId] }),
      queryClient.invalidateQueries({ queryKey: ["movements", householdId, productId] }),
      queryClient.invalidateQueries({ queryKey: ["activity", householdId] }),
    ]);
  };
}

export function useReplenish(
  householdId: string,
  productId: string,
): UseMutationResult<void, Error, MoveRequest> {
  const { api } = useApp();
  const invalidate = useInvalidateStock(householdId, productId);
  return useMutation({
    mutationFn: async (body: MoveRequest): Promise<void> => {
      await api.POST("/api/products/{productId}/replenishments", {
        params: { path: { productId } },
        body,
      });
    },
    onSuccess: invalidate,
  });
}

export function useConsume(
  householdId: string,
  productId: string,
): UseMutationResult<void, Error, MoveRequest> {
  const { api } = useApp();
  const invalidate = useInvalidateStock(householdId, productId);
  return useMutation({
    mutationFn: async (body: MoveRequest): Promise<void> => {
      await api.POST("/api/products/{productId}/consumptions", {
        params: { path: { productId } },
        body,
      });
    },
    onSuccess: invalidate,
  });
}

export function useCorrect(
  householdId: string,
  productId: string,
): UseMutationResult<void, Error, { movementId: number } & CorrectionRequest> {
  const { api } = useApp();
  const invalidate = useInvalidateStock(householdId, productId);
  return useMutation({
    mutationFn: async ({ movementId, ...body }): Promise<void> => {
      await api.POST("/api/movements/{movementId}/corrections", {
        params: { path: { movementId } },
        body,
      });
    },
    onSuccess: invalidate,
  });
}

export function useSetWanted(
  householdId: string,
): UseMutationResult<void, Error, { productId: string; wanted: boolean }> {
  const { api } = useApp();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ productId, wanted }): Promise<void> => {
      await api.PUT("/api/products/{productId}/wanted", {
        params: { path: { productId } },
        body: { wanted },
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["stocks", householdId] }),
  });
}
