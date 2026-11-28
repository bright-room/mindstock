import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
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

export type SessionView =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "route"; route: StartRoute };

// セッション問い合わせの結果を画面の出し分けに変換する。
// - データがあれば(再取得が失敗していても)それに従う。一時的な失敗で画面を落とさない。
// - 401 は createApi の onUnauthorized がウェルカム画面へ遷移させるので、その間は読み込み中にする。
// - それ以外の失敗(通信失敗・5xx)は未認証ではなく「起動失敗」として扱う(session.md UC-3)。
export function sessionView(query: {
  isPending: boolean;
  data: SessionStatus | undefined;
  error: unknown;
}): SessionView {
  if (query.data !== undefined) {
    return { kind: "route", route: routeFor(query.data) };
  }
  if (query.isPending) {
    return { kind: "loading" };
  }
  if (query.error instanceof ApiError && query.error.status === 401) {
    return { kind: "loading" };
  }
  return { kind: "error" };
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
