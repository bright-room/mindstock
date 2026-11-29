import type { Meta, StoryObj } from "@storybook/react-vite";

const colors = [
  { name: "ground", value: "#FAF6F2", cls: "bg-ground text-ink" },
  { name: "surface", value: "#FFFFFF", cls: "bg-surface text-ink" },
  { name: "ink", value: "#2A1A10", cls: "bg-ink text-surface" },
  { name: "ink-sub", value: "#6B5446", cls: "bg-ink-sub text-surface" },
  { name: "band", value: "#B5521A", cls: "bg-band text-surface" },
  { name: "band-sub", value: "#FFF1E6", cls: "bg-band-sub text-band" },
  { name: "primary", value: "#E8833A", cls: "bg-primary text-ink" },
  { name: "primary-ink", value: "#A84A12", cls: "bg-primary-ink text-surface" },
  { name: "tint", value: "#FDEBDD", cls: "bg-tint text-primary-ink" },
  { name: "tint-strong", value: "#FFE0C2", cls: "bg-tint-strong text-primary-ink" },
  { name: "tint-muted", value: "#F0E4DA", cls: "bg-tint-muted text-ink" },
  { name: "line", value: "#EADBD0", cls: "bg-line text-ink" },
  { name: "status-out", value: "#D93A2B", cls: "bg-status-out text-status-out-ink" },
  { name: "error", value: "#B42318", cls: "bg-error text-surface" },
  { name: "status-low", value: "#FFC46B", cls: "bg-status-low text-status-low-ink" },
  { name: "status-ok", value: "#FBE6D6", cls: "bg-status-ok text-status-ok-ink" },
  { name: "dot", value: "#FFD08A", cls: "bg-dot text-ink" },
  { name: "nav", value: "#2A1A10", cls: "bg-nav text-nav-ink" },
];

const radii = [
  { name: "rounded-sm (12px)", cls: "rounded-sm" },
  { name: "rounded-row (18px)", cls: "rounded-row" },
  { name: "rounded-card (20px)", cls: "rounded-card" },
  { name: "rounded-band (28px)", cls: "rounded-band" },
  { name: "rounded-header (14px)", cls: "rounded-header" },
  { name: "rounded-full", cls: "rounded-full" },
];

function Tokens() {
  return (
    <div className="space-y-8 bg-ground p-4 text-ink">
      <section>
        <h2 className="mb-2 text-base font-bold">色</h2>
        <div className="grid grid-cols-2 gap-2">
          {colors.map((c) => (
            <div key={c.name} className={`${c.cls} rounded-sm border border-line p-3`}>
              <div className="text-sm font-bold">{c.name}</div>
              <div className="text-xs">{c.value}</div>
              <div className="text-base">あいうえお 在庫 123</div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-base font-bold">角丸</h2>
        <div className="flex flex-wrap gap-3">
          {radii.map((r) => (
            <div key={r.name} className="text-center text-xs">
              <div className={`${r.cls} mb-1 h-16 w-24 bg-tint-strong`} />
              {r.name}
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-base font-bold">文字サイズ</h2>
        <p className="text-[30px] font-extrabold">30px / 800 見出し</p>
        <p className="text-base">16px 本文・入力欄</p>
        <p className="text-[13px] text-ink-sub">13px 補助</p>
        <p className="text-[11px] text-ink-sub">11px 最小(チップのみ)</p>
      </section>
    </div>
  );
}

const meta = { title: "Theme/Tokens", component: Tokens } satisfies Meta<typeof Tokens>;
export default meta;

export const All: StoryObj<typeof meta> = {};
