import type { components } from "../api/schema.gen";

type Schemas = components["schemas"];

export const households: Schemas["Household"][] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    name: "わが家",
    myRole: "owner",
    members: [
      { residentId: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう", role: "owner" },
    ],
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    name: "実家",
    myRole: "viewer",
    members: [
      { residentId: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう", role: "viewer" },
    ],
  },
];

// 複数メンバー(owner / member / viewer)の世帯。設定や世帯まわりの Story 用。
export const familyHousehold: Schemas["Household"] = {
  id: "00000000-0000-4000-8000-000000000003",
  name: "わが家",
  myRole: "owner",
  members: [
    { residentId: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう", role: "owner" },
    { residentId: "00000000-0000-4000-8000-0000000000a2", displayName: "はなこ", role: "member" },
    { residentId: "00000000-0000-4000-8000-0000000000a3", displayName: "おばあちゃん", role: "viewer" },
  ],
};

function stock(
  n: number,
  name: string,
  unit: string,
  minimumStock: number,
  quantity: number,
  status: Schemas["StockStatus"],
  forecastDays?: number,
): Schemas["Stock"] {
  return {
    product: {
      id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
      householdId: households[0].id,
      name,
      unit,
      minimumStock,
      status: "active",
    },
    quantity,
    status,
    wanted: false,
    need: status === "ok" ? "none" : "shortage",
    forecastDays,
  };
}

export const stocks: Schemas["Stock"][] = [
  stock(1, "牛乳", "本", 1, 0, "out"),
  stock(2, "トイレットペーパー", "ロール", 4, 2, "low", 5),
  stock(3, "シャンプー", "本", 2, 1, "low", 9),
  stock(4, "お米", "kg", 2, 3, "ok", 20),
  stock(5, "洗濯洗剤", "本", 1, 2, "ok"),
  stock(6, "ティッシュ", "箱", 2, 5, "ok", 30),
];

const HOUR = 60 * 60 * 1000;

export const movements: Schemas["Movement"][] = [
  {
    id: 3,
    kind: "consumption",
    quantity: 1,
    effectiveQuantity: 1,
    occurredAt: new Date(Date.now() - 2 * HOUR).toISOString(),
    actor: { residentId: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう" },
    note: "朝食",
  },
  {
    id: 2,
    kind: "replenishment",
    quantity: 6,
    effectiveQuantity: 4,
    occurredAt: new Date(Date.now() - 72 * HOUR).toISOString(),
    actor: { residentId: "00000000-0000-4000-8000-0000000000a2", displayName: "はなこ" },
    note: "まとめ買い",
    correction: { quantity: 4, reason: "数え間違い" },
  },
  {
    id: 1,
    kind: "consumption",
    quantity: 2,
    effectiveQuantity: 2,
    occurredAt: new Date(Date.now() - 10 * 24 * HOUR).toISOString(),
    actor: { residentId: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう" },
    note: "",
  },
];

export const session: Schemas["SessionStatus"] = {
  status: "registered",
  resident: { id: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう" },
};

function entry(id: number, movement: Schemas["Movement"], s: Schemas["Stock"]): Schemas["ActivityEntry"] {
  return {
    ...movement,
    id,
    product: { id: s.product.id, name: s.product.name, unit: s.product.unit },
  };
}

export const activity: Schemas["ActivityEntry"][] = [
  entry(13, movements[0], stocks[0]),
  entry(12, movements[1], stocks[1]),
  entry(11, movements[2], stocks[3]),
];
