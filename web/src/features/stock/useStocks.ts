import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import type { Stock } from "./stockLabels";

export type { Stock };
export type Movement = components["schemas"]["Movement"];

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
