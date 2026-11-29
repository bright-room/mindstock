import { ErrorResponse, UserManager, WebStorageStateStore } from "oidc-client-ts";
import type { PublicConfig } from "../config";

export type Auth = {
  signIn(): Promise<void>;
  handleCallback(): Promise<void>;
  getToken(): Promise<string | null>;
  signOut(): Promise<void>;
};

type TokenSource = Pick<UserManager, "getUser" | "signinSilent" | "removeUser">;

// 期限のこの秒数前から更新する。期限ぎりぎりのトークンで送って途中で切れるのを避ける。
export const REFRESH_MARGIN_SECONDS = 60;

// 期限切れ(または期限間近)でもリフレッシュトークンがあれば 1 回だけ更新を試みる(翌朝の再訪で再サインインを求めないため)。
// 同時に呼ばれた場合は進行中の更新を共有し、signinSilent を重複させない。
// - IdP に拒否された(ErrorResponse・結果なし)ら、ユーザ情報を消して null(呼び出し側は 401 → ウェルカム画面)。
// - 通信障害・タイムアウト・IdP の一時障害はユーザ情報を残して例外を投げる(その呼び出しだけが失敗し、再試行できる)。
export function createTokenGetter(manager: TokenSource): () => Promise<string | null> {
  let refreshing: Promise<string | null> | null = null;

  // IdP の一時障害を表すエラーコード(RFC 6749 / 6750)。拒否ではないので refresh token を消さない。
  const TRANSIENT_ERRORS = new Set(["server_error", "temporarily_unavailable"]);

  // 拒否されても、別タブが先に同じ refresh token で更新していれば(ローテーションで旧トークンは無効)、
  // localStorage には新しいユーザが入っている。それを使い、消さない(消すと全タブがサインアウトされる)。
  const rejected = async (usedRefreshToken: string): Promise<string | null> => {
    const current = await manager.getUser();
    if (current !== null && current.refresh_token !== usedRefreshToken && !current.expired) {
      return current.access_token;
    }
    await manager.removeUser();
    return null;
  };

  const refresh = (usedRefreshToken: string): Promise<string | null> => {
    refreshing ??= manager
      .signinSilent()
      .then(
        (renewed) =>
          renewed !== null && !renewed.expired
            ? renewed.access_token
            : rejected(usedRefreshToken),
        (error: unknown) => {
          if (error instanceof ErrorResponse && !TRANSIENT_ERRORS.has(error.error ?? "")) {
            return rejected(usedRefreshToken);
          }
          throw error;
        },
      )
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };

  return async () => {
    const user = await manager.getUser();
    if (user === null) {
      return null;
    }
    const expiring =
      user.expired || (user.expires_in !== undefined && user.expires_in <= REFRESH_MARGIN_SECONDS);
    if (!expiring) {
      return user.access_token;
    }
    if (!user.refresh_token) {
      return user.expired ? null : user.access_token;
    }
    return refresh(user.refresh_token);
  };
}

export function createAuth(cfg: PublicConfig): Auth {
  const manager = new UserManager({
    authority: cfg.issuer,
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    post_logout_redirect_uri: cfg.postLogoutRedirectUri,
    scope: cfg.scope,
    response_type: "code",
    // 更新は getToken だけが行う(自動更新と同時に走ると refresh token を二重に使うため)。
    automaticSilentRenew: false,
    userStore: new WebStorageStateStore({ store: window.localStorage }),
  });

  return {
    signIn: () => manager.signinRedirect(),
    async handleCallback() {
      // リダイレクトとサイレント更新(iframe)の両方のコールバックを処理する。
      await manager.signinCallback();
    },
    getToken: createTokenGetter(manager),
    // end_session は呼ばない(設計書 §6.4)。ローカルのユーザ情報を破棄するだけ。
    signOut: () => manager.removeUser(),
  };
}
