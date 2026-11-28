import type { User } from "oidc-client-ts";
import { describe, expect, it, vi } from "vitest";
import { createTokenGetter } from "./auth";

function user(fields: { access_token: string; expired: boolean; refresh_token?: string }): User {
  return fields as unknown as User;
}

function manager(current: User | null, signinSilent: () => Promise<User | null>) {
  return {
    getUser: vi.fn().mockResolvedValue(current),
    signinSilent: vi.fn(signinSilent),
  };
}

describe("createTokenGetter", () => {
  it("有効なトークンはそのまま返す", async () => {
    const m = manager(user({ access_token: "a", expired: false }), () => Promise.resolve(null));

    expect(await createTokenGetter(m)()).toBe("a");
    expect(m.signinSilent).not.toHaveBeenCalled();
  });

  it("未サインインなら null", async () => {
    const m = manager(null, () => Promise.resolve(null));

    expect(await createTokenGetter(m)()).toBeNull();
    expect(m.signinSilent).not.toHaveBeenCalled();
  });

  it("期限切れでリフレッシュトークンが無ければ更新を試みず null", async () => {
    const m = manager(user({ access_token: "old", expired: true }), () => Promise.resolve(null));

    expect(await createTokenGetter(m)()).toBeNull();
    expect(m.signinSilent).not.toHaveBeenCalled();
  });

  it("期限切れでも更新に成功すれば新しいトークンを返す", async () => {
    const m = manager(user({ access_token: "old", expired: true, refresh_token: "r" }), () =>
      Promise.resolve(user({ access_token: "new", expired: false })),
    );

    expect(await createTokenGetter(m)()).toBe("new");
    expect(m.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("期限切れで更新に失敗すれば null", async () => {
    const m = manager(user({ access_token: "old", expired: true, refresh_token: "r" }), () =>
      Promise.reject(new Error("invalid_grant")),
    );

    expect(await createTokenGetter(m)()).toBeNull();
  });

  it("同時に呼ばれても更新は 1 回だけ", async () => {
    let resolve: (u: User) => void = () => {};
    const m = manager(
      user({ access_token: "old", expired: true, refresh_token: "r" }),
      () => new Promise<User>((r) => (resolve = r)),
    );
    const getToken = createTokenGetter(m);

    const pending = Promise.all([getToken(), getToken(), getToken()]);
    await vi.waitFor(() => expect(m.signinSilent).toHaveBeenCalled());
    resolve(user({ access_token: "new", expired: false }));

    expect(await pending).toEqual(["new", "new", "new"]);
    expect(m.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("更新が終わった後に再び期限切れなら再度更新する", async () => {
    const m = manager(user({ access_token: "old", expired: true, refresh_token: "r" }), () =>
      Promise.resolve(user({ access_token: "new", expired: false })),
    );
    const getToken = createTokenGetter(m);

    await getToken();
    await getToken();

    expect(m.signinSilent).toHaveBeenCalledTimes(2);
  });
});
