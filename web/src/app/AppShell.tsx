import { useNavigate, useRouterState } from "@tanstack/react-router";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useActiveHousehold } from "../features/household/activeHousehold";
import { HouseholdSwitcherDialog } from "../features/household/HouseholdSwitcherDialog";
import { NotificationSheet } from "../features/notification/NotificationSheet";
import { BottomNav } from "../ui/BottomNav";
import { Sidebar } from "../ui/Sidebar";
import { useWide } from "../ui/useWide";
import { useHouseholdEvents } from "./useHouseholdEvents";

const NAV_ITEMS = [
  { to: "/", label: "在庫" },
  { to: "/shopping", label: "買い物" },
  { to: "/activity", label: "履歴" },
  { to: "/settings", label: "設定" },
] as const;

// 既定値は何もしない関数。AppShell の外(単体テスト等)でも画面を描ける。
const OpenNotificationsContext = createContext<() => void>(() => {});

export function useOpenNotifications(): () => void {
  return useContext(OpenNotificationsContext);
}

const OpenSwitcherContext = createContext<() => void>(() => {});

export function useOpenHouseholdSwitcher(): () => void {
  return useContext(OpenSwitcherContext);
}

// アクティブ世帯があるときだけ置く。フックを条件付きで呼べないので子コンポーネントにする。
function HouseholdEvents({ householdId }: { householdId: string }) {
  useHouseholdEvents(householdId);
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const wide = useWide();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { active } = useActiveHousehold();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // 開いた時点の世帯 ID を持つ。世帯が切り替わると一致しなくなり、自然に閉じる。
  const [notificationsFor, setNotificationsFor] = useState<string | null>(null);
  const openNotifications = () => setNotificationsFor(active?.id ?? null);
  // 世帯が変わったら、戻ってきても開き直さないよう状態ごと捨てる。
  const [seenId, setSeenId] = useState(active?.id);
  if (seenId !== active?.id) {
    setSeenId(active?.id);
    setNotificationsFor(null);
  }
  const sheet = active !== null && (
    <NotificationSheet
      open={notificationsFor === active.id}
      householdId={active.id}
      onClose={() => setNotificationsFor(null)}
      onOpenProduct={(productId) =>
        void navigate({ to: "/stock/$productId", params: { productId } })
      }
    />
  );

  const events = active !== null && <HouseholdEvents householdId={active.id} />;

  if (wide) {
    return (
      <OpenNotificationsContext.Provider value={openNotifications}>
        {events}
        <Sidebar
          householdName={active?.name}
          onSwitchHousehold={() => setSwitcherOpen(true)}
          items={NAV_ITEMS}
          current={pathname}
          onSelect={(to) => void navigate({ to })}
          onOpenNotifications={openNotifications}
        />
        <div className="ml-60">{children}</div>
        <HouseholdSwitcherDialog open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
        {sheet}
      </OpenNotificationsContext.Provider>
    );
  }

  return (
    <OpenNotificationsContext.Provider value={openNotifications}>
      <OpenSwitcherContext.Provider value={() => setSwitcherOpen(true)}>
        {events}
        <div className="pb-28">{children}</div>
        <BottomNav
          items={NAV_ITEMS}
          current={pathname}
          onSelect={(to) => void navigate({ to })}
        />
        <HouseholdSwitcherDialog open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
        {sheet}
      </OpenSwitcherContext.Provider>
    </OpenNotificationsContext.Provider>
  );
}
