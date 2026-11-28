import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import type { Api } from "../api/client";
import type { Auth } from "./auth";

type AppContext = { api: Api; auth: Auth };

const Context = createContext<AppContext | null>(null);

export function AppContextProvider({
  api,
  auth,
  children,
}: AppContext & { children: ReactNode }) {
  return <Context.Provider value={{ api, auth }}>{children}</Context.Provider>;
}

export function useApp(): AppContext {
  const value = useContext(Context);
  if (value === null) {
    throw new Error("AppContextProvider is missing");
  }
  return value;
}

export function AppProviders({
  api,
  auth,
  queryClient,
  children,
}: AppContext & { queryClient: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={auth}>
        {children}
      </AppContextProvider>
    </QueryClientProvider>
  );
}
