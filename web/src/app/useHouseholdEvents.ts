import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useApp } from "./AppProviders";
import { showNotice } from "./notice";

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
              invalidate(["invitations", householdId]);
              invalidate(["activity", householdId]);
              invalidate(["movements", householdId]);
              break;
            case "membership.revoked":
              invalidate(["households"]);
              showNotice("この世帯のメンバーではなくなりました");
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
      }),
    [events, householdId, queryClient],
  );
}
