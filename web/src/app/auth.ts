import { UserManager, WebStorageStateStore } from "oidc-client-ts";
import type { PublicConfig } from "../config";

export type Auth = {
  signIn(): Promise<void>;
  handleCallback(): Promise<void>;
  getToken(): Promise<string | null>;
  signOut(): Promise<void>;
};

type TokenSource = Pick<UserManager, "getUser" | "signinSilent">;

// 期限切れでもリフレッシュトークンがあれば 1 回だけ更新を試みる(翌朝の再訪で再サインインを求めないため)。
// 同時に呼ばれた場合は進行中の更新を共有し、signinSilent を重複させない。
export function createTokenGetter(manager: TokenSource): () => Promise<string | null> {
  let refreshing: Promise<string | null> | null = null;

  const refresh = (): Promise<string | null> => {
    refreshing ??= manager
      .signinSilent()
      .then((renewed) => (renewed !== null && !renewed.expired ? renewed.access_token : null))
      .catch(() => null)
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
    if (!user.expired) {
      return user.access_token;
    }
    if (!user.refresh_token) {
      return null;
    }
    return refresh();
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
    automaticSilentRenew: true,
    // 既定(undefined)ではタイムアウト時に無制限に再試行する。
    maxSilentRenewTimeoutRetries: 2,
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
