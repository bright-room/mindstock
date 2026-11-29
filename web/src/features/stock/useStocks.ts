import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useApp } from "../../app/AppProviders";
import type { Stock } from "./stockLabels";

export type { Stock };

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
