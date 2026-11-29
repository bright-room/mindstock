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

export const session: Schemas["SessionStatus"] = {
  status: "registered",
  resident: { id: "00000000-0000-4000-8000-0000000000a1", displayName: "たろう" },
};
