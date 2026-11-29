import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { households, stocks } from "../testing/samples";
import { withApi } from "../testing/StoryProviders";
import { AppShell } from "./AppShell";

const meta: Meta<typeof AppShell> = {
  title: "app/AppShell",
  component: AppShell,
  decorators: [
    withApi({
      GET: {
        "/api/households": () => ({ data: { households } }),
        "/api/households/{householdId}/stocks": () => ({ data: { stocks } }),
      },
    }),
  ],
};
export default meta;

function Placeholder() {
  return (
    <main className="p-6">
      <h1 className="m-0 text-3xl font-extrabold text-ink">本文</h1>
      <p className="text-ink-sub">AppShell の中身の差し込み先です。</p>
    </main>
  );
}

function Demo() {
  const [router] = useState(() => {
    const root = createRootRoute({
      component: () => (
        <AppShell>
          <Outlet />
        </AppShell>
      ),
    });
    const paths = ["/", "/shopping", "/activity", "/settings"];
    const routes = paths.map((path) => createRoute({ getParentRoute: () => root, path, component: Placeholder }));
    return createRouter({
      routeTree: root.addChildren(routes),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
  });
  return <RouterProvider router={router} />;
}

export const Narrow: StoryObj<typeof AppShell> = { render: () => <Demo /> };

export const Wide: StoryObj<typeof AppShell> = {
  render: () => <Demo />,
  globals: { viewport: { value: "desktop", isRotated: false } },
};
