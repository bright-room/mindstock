import { useState } from "react";
import { showNotice } from "../../app/notice";
import { useFindArchivedByJan, type Product } from "./useProducts";

const DUPLICATE_JAN = "このJANコードの商品はすでに在庫にあります。";

type JanConflict = {
  // 同じ JAN のアーカイブ済み商品(ArchivedJanDialog に渡す)。無ければ null
  archived: Product | null;
  close: () => void;
  // JAN の重複(409)を受けて、相手がアーカイブ済みなら確認ダイアログを開き、そうでなければ通知する
  handle: (jan: string) => Promise<void>;
};

export function useJanConflict(householdId: string): JanConflict {
  const find = useFindArchivedByJan(householdId);
  const [archived, setArchived] = useState<Product | null>(null);
  const handle = async (jan: string) => {
    const found = await find(jan);
    if (found === null) {
      showNotice(DUPLICATE_JAN);
      return;
    }
    setArchived(found);
  };
  return { archived, close: () => setArchived(null), handle };
}
