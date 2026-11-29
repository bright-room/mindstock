import type { components } from "../../api/schema.gen";

type Role = components["schemas"]["Role"];
type GrantableRole = components["schemas"]["GrantableRole"];

export function isOwner(role: Role): boolean {
  return role === "owner";
}

// 在庫の記録・商品の追加ができるのは owner / member。
export function canEditStock(role: Role): boolean {
  return role === "owner" || role === "member";
}

// 商品マスタの管理(設定変更・画像)は owner だけ(サーバの CanManageMaster と同じ)。
export function canManageMaster(role: Role): boolean {
  return isOwner(role);
}

export function roleLabel(role: Role): string {
  switch (role) {
    case "owner":
      return "オーナー";
    case "member":
      return "編集できる";
    case "viewer":
      return "閲覧のみ";
  }
}

export function roleDescription(role: GrantableRole): string {
  switch (role) {
    case "member":
      return "在庫の補充・消費・商品の追加ができます。";
    case "viewer":
      return "在庫を見ることだけできます。記録は変更できません。";
  }
}
