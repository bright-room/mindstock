import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { useSession } from "../session/useSession";

export const ACTIVE_HOUSEHOLD_KEY = "mindstock.active_household.v1";

export type Household = components["schemas"]["Household"];

// 保存 ID が一覧にあればその世帯、無ければ(退出済み・不正値など)先頭、一覧が空なら null。
export function pickActive(households: Household[], storedId: string | null): Household | null {
  const stored = households.find((household) => household.id === storedId);
  return stored ?? households[0] ?? null;
}

const listeners = new Set<() => void>();

function readStored(): string | null {
  try {
    return localStorage.getItem(ACTIVE_HOUSEHOLD_KEY);
  } catch {
    return null;
  }
}

function writeStored(id: string): void {
  try {
    localStorage.setItem(ACTIVE_HOUSEHOLD_KEY, id);
  } catch {
    // 保存できなくてもメモリ上の選択は購読者へ通知する
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useHouseholds(): UseQueryResult<Household[]> {
  const { api } = useApp();
  const session = useSession();
  return useQuery({
    queryKey: ["households"],
    retry: false,
    enabled: session.data?.status === "registered",
    queryFn: async (): Promise<Household[]> => {
      const { data } = await api.GET("/api/households");
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.households;
    },
  });
}

export function useActiveHousehold(): {
  households: Household[];
  active: Household | null;
  setActive: (id: string) => void;
} {
  const { data } = useHouseholds();
  const households = data ?? [];
  const stored = useSyncExternalStore(subscribe, readStored);
  const active = pickActive(households, stored);

  // 保存値が古い・不正なら、選び直した結果で書き直す。
  useEffect(() => {
    if (active !== null && active.id !== stored) {
      writeStored(active.id);
    }
  }, [active, stored]);

  return { households, active, setActive: writeStored };
}

// 作成・参加した世帯を一覧キャッシュへ先に入れてから選択する。
// 再取得が終わるまで一覧に無いと、pickActive が先頭へ倒れて保存 ID が書き換わってしまう。
export function useActivateHousehold(): (household: Household) => void {
  const queryClient = useQueryClient();
  return (household) => {
    queryClient.setQueryData<Household[]>(["households"], (old) => [
      ...(old ?? []).filter((existing) => existing.id !== household.id),
      household,
    ]);
    writeStored(household.id);
  };
}
