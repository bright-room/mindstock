import BottomNavigation from "@mui/material/BottomNavigation";
import BottomNavigationAction from "@mui/material/BottomNavigationAction";
import Drawer from "@mui/material/Drawer";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Paper from "@mui/material/Paper";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useActiveHousehold } from "../features/household/activeHousehold";
import { HouseholdSwitcherDialog } from "../features/household/HouseholdSwitcherDialog";

const NAV_ITEMS = [
  { to: "/", label: "在庫" },
  { to: "/shopping", label: "買い物" },
  { to: "/activity", label: "履歴" },
  { to: "/settings", label: "設定" },
] as const;

const SIDEBAR_WIDTH = 240;

export function AppShell({ children }: { children: ReactNode }) {
  const wide = useMediaQuery("(min-width:840px)");
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { active } = useActiveHousehold();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  if (wide) {
    return (
      <>
        <Drawer
          variant="permanent"
          sx={{ width: SIDEBAR_WIDTH, "& .MuiDrawer-paper": { width: SIDEBAR_WIDTH } }}
        >
          <nav aria-label="メイン">
            <List>
              <ListItemButton onClick={() => setSwitcherOpen(true)}>
                <ListItemText primary={active?.name} />
              </ListItemButton>
              {NAV_ITEMS.map((item) => (
                <ListItemButton
                  key={item.to}
                  selected={pathname === item.to}
                  aria-current={pathname === item.to ? "page" : undefined}
                  onClick={() => void navigate({ to: item.to })}
                >
                  <ListItemText primary={item.label} />
                </ListItemButton>
              ))}
            </List>
          </nav>
        </Drawer>
        <div className="ml-60">{children}</div>
        <HouseholdSwitcherDialog open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
      </>
    );
  }

  return (
    <>
      <div className="pb-16">{children}</div>
      <Paper className="fixed inset-x-0 bottom-0" elevation={3}>
        <BottomNavigation component="nav" aria-label="メイン" showLabels value={pathname}>
          {NAV_ITEMS.map((item) => (
            <BottomNavigationAction
              key={item.to}
              label={item.label}
              value={item.to}
              aria-current={pathname === item.to ? "page" : undefined}
              onClick={() => void navigate({ to: item.to })}
            />
          ))}
        </BottomNavigation>
      </Paper>
    </>
  );
}
