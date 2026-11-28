import { UserManager, WebStorageStateStore } from "oidc-client-ts";
import type { PublicConfig } from "../config";

export type Auth = {
  signIn(): Promise<void>;
  handleCallback(): Promise<void>;
  getToken(): Promise<string | null>;
  signOut(): Promise<void>;
};

export function createAuth(cfg: PublicConfig): Auth {
  const manager = new UserManager({
    authority: cfg.issuer,
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    post_logout_redirect_uri: cfg.postLogoutRedirectUri,
    scope: cfg.scope,
    response_type: "code",
    automaticSilentRenew: true,
    userStore: new WebStorageStateStore({ store: window.localStorage }),
  });

  return {
    signIn: () => manager.signinRedirect(),
    async handleCallback() {
      await manager.signinRedirectCallback();
    },
    async getToken() {
      const user = await manager.getUser();
      if (user === null || user.expired) {
        return null;
      }
      return user.access_token;
    },
    // end_session は呼ばない(設計書 §6.4)。ローカルのユーザ情報を破棄するだけ。
    signOut: () => manager.removeUser(),
  };
}
