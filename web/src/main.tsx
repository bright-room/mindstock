import "@fontsource/m-plus-rounded-1c/400.css";
import "@fontsource/m-plus-rounded-1c/700.css";
import "@fontsource/m-plus-rounded-1c/800.css";
import "./theme/index.css";

import { QueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createApi } from "./api/client";
import { AppProviders } from "./app/AppProviders";
import { createAuth } from "./app/auth";
import { createHouseholdEvents } from "./app/householdEvents";
import { showNotice } from "./app/notice";
import { createAppRouter } from "./app/router";
import { loadConfig } from "./config";

async function bootstrap() {
  const cfg = await loadConfig();
  const auth = createAuth(cfg);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false } },
  });
  const router = createAppRouter();
  const onUnauthorized = () => {
    // サーバが拒否したトークンを localStorage に残さない
    auth.signOut().catch(() => showNotice("サインイン情報を消せませんでした"));
    queryClient.removeQueries({ queryKey: ["session"] });
    void router.navigate({ to: "/welcome", replace: true });
  };
  const api = createApi(auth.getToken, onUnauthorized);
  const events = createHouseholdEvents(auth.getToken, onUnauthorized);

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppProviders api={api} auth={auth} events={events} queryClient={queryClient}>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  );
}

void bootstrap();
