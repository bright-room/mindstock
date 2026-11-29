import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";

export type StartRoute = "/welcome" | "/onboarding" | "/need-household" | "/";

export type SessionStatus = {
  authenticated: boolean;
  status?: "registered" | "unregistered";
  resident?: { id: string; displayName: string };
};

export function startRoute(input: {
  authenticated: boolean;
  session?: { status: "registered" | "unregistered" };
  householdCount?: number;
}): StartRoute {
  if (!input.authenticated) {
    return "/welcome";
  }
  if (input.session?.status === "unregistered") {
    return "/onboarding";
  }
  return input.session?.status === "registered" && input.householdCount === 0
    ? "/need-household"
    : "/";
}

export function routeFor(data: SessionStatus, householdCount?: number): StartRoute {
  return startRoute({
    authenticated: data.authenticated,
    session: data.status ? { status: data.status } : undefined,
    householdCount,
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
//
// households は登録済みのときだけ見る(読み込み中は loading、失敗は同じ規則で error)。
type QueryState<T> = { isPending: boolean; data: T | undefined; error: unknown };

function failureView(query: QueryState<unknown>): SessionView {
  if (query.isPending) {
    return { kind: "loading" };
  }
  if (query.error instanceof ApiError && query.error.status === 401) {
    return { kind: "loading" };
  }
  return { kind: "error" };
}

export function sessionView(
  query: QueryState<SessionStatus>,
  households?: QueryState<unknown[]>,
): SessionView {
  if (query.data === undefined) {
    return failureView(query);
  }
  if (query.data.status === "registered" && households !== undefined) {
    if (households.data === undefined) {
      return failureView(households);
    }
    return { kind: "route", route: routeFor(query.data, households.data.length) };
  }
  return { kind: "route", route: routeFor(query.data) };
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
      return { authenticated: true, status: data?.status, resident: data?.resident };
    },
  });
}
