import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useApp } from "../../app/AppProviders";

export type StartRoute = "/welcome" | "/onboarding" | "/";

export type SessionStatus = {
  authenticated: boolean;
  status?: "registered" | "unregistered";
};

export function startRoute(input: {
  authenticated: boolean;
  session?: { status: "registered" | "unregistered" };
}): StartRoute {
  if (!input.authenticated) {
    return "/welcome";
  }
  return input.session?.status === "unregistered" ? "/onboarding" : "/";
}

export function routeFor(data: SessionStatus): StartRoute {
  return startRoute({
    authenticated: data.authenticated,
    session: data.status ? { status: data.status } : undefined,
  });
}

export function useSession(): UseQueryResult<SessionStatus> {
  const { api, auth } = useApp();
  return useQuery({
    queryKey: ["session"],
    retry: false,
    queryFn: async (): Promise<SessionStatus> => {
      if ((await auth.getToken()) === null) {
        return { authenticated: false };
      }
      const { data } = await api.GET("/api/session");
      return { authenticated: true, status: data?.status };
    },
  });
}
