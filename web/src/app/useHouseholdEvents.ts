import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useApp } from "./AppProviders";
import { showNotice } from "./notice";

// 世帯から外れた。revoked の受信時と、接続時の 403/404 で同じ扱いにする
function leftHousehold(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ["households"] });
  showNotice("この世帯のメンバーではなくなりました");
}

/** 世帯のイベントを受けて、該当するクエリを無効化する。 */
export function useHouseholdEvents(householdId: string): void {
  const { events } = useApp();
  const queryClient = useQueryClient();

  useEffect(
    () =>
      events(householdId, {
        onEvent(e) {
          const invalidate = (queryKey: readonly unknown[]) =>
            void queryClient.invalidateQueries({ queryKey });
          switch (e.type) {
            case "stock.changed":
              invalidate(["stocks", householdId]);
              invalidate(["movements", householdId, e.productId]);
              invalidate(["activity", householdId]);
              break;
            case "product.changed":
              invalidate(["stocks", householdId]);
              invalidate(["products", householdId]);
              invalidate(["movements", householdId, e.productId]);
              invalidate(["activity", householdId]);
              break;
            case "household.changed":
              invalidate(["households"]);
              // 本人の改名なら、別タブのセッション(表示名)も古くなる
              invalidate(["session"]);
              invalidate(["invitations", householdId]);
              invalidate(["activity", householdId]);
              invalidate(["movements", householdId]);
              break;
            case "membership.revoked":
              leftHousehold(queryClient);
              break;
          }
        },
        // 切断中に取りこぼしたイベントがありうるので、この世帯のクエリを全部取り直す
        onReconnect() {
          void queryClient.invalidateQueries({
            predicate: (q) => q.queryKey[1] === householdId,
          });
          void queryClient.invalidateQueries({ queryKey: ["households"] });
        },
        onGone: () => leftHousehold(queryClient),
      }),
    [events, householdId, queryClient],
  );
}
