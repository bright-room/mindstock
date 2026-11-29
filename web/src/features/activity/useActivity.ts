import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";

export type ActivityEntry = components["schemas"]["ActivityEntry"];

export function useActivity(householdId: string): UseQueryResult<ActivityEntry[]> {
  const { api } = useApp();
  return useQuery({
    queryKey: ["activity", householdId],
    queryFn: async (): Promise<ActivityEntry[]> => {
      const { data } = await api.GET("/api/households/{householdId}/activity", {
        params: { path: { householdId } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.entries;
    },
  });
}
