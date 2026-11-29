package stock_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	"github.com/bright-room/mindstock/server/internal/app/apptest"
	"github.com/bright-room/mindstock/server/internal/app/household/householdtest"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/app/stock/stocktest"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
)

type passTxRunner struct{}

func (passTxRunner) InTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return fn(ctx)
}

// now は JST の正午に固定する。「N 日前」が JST の日付の境目をまたがないようにするため。
var now = time.Date(2026, 11, 29, 12, 0, 0, 0, dstock.JST)

func daysAgo(n int) time.Time { return now.AddDate(0, 0, -n) }

type env struct {
	svc        *appstock.Service
	products   *producttest.Products
	movements  *stocktest.Movements
	wanted     *stocktest.Wanted
	households *householdtest.Households
	residents  *stocktest.Residents
	rec        *apptest.Recorder

	owner, member, viewer, stranger dresident.Resident
	hid, otherHID                   dhousehold.ID
}

func newResident(t *testing.T, sub string) dresident.Resident {
	t.Helper()
	s, err := dresident.NewAuthSubject(sub)
	if err != nil {
		t.Fatal(err)
	}
	n, err := dresident.NewDisplayName(sub)
	if err != nil {
		t.Fatal(err)
	}
	return dresident.Register(s, n)
}

func newEnv(t *testing.T) env {
	t.Helper()
	e := env{
		products:   producttest.NewProducts(),
		movements:  stocktest.NewMovements(),
		wanted:     stocktest.NewWanted(),
		rec:        &apptest.Recorder{},
		households: householdtest.NewHouseholds(),
		owner:      newResident(t, "owner"),
		member:     newResident(t, "member"),
		viewer:     newResident(t, "viewer"),
		stranger:   newResident(t, "stranger"),
	}
	e.residents = stocktest.NewResidents(e.owner, e.member, e.viewer, e.stranger)
	hn, err := dhousehold.NewName("我が家")
	if err != nil {
		t.Fatal(err)
	}
	h := dhousehold.Create(hn, e.owner)
	h.Members = append(h.Members,
		dhousehold.Member{Resident: e.member, Role: dhousehold.RoleMember},
		dhousehold.Member{Resident: e.viewer, Role: dhousehold.RoleViewer},
	)
	other := dhousehold.Create(hn, e.stranger)
	for _, x := range []dhousehold.Household{h, other} {
		if err := e.households.Create(context.Background(), x); err != nil {
			t.Fatal(err)
		}
	}
	e.hid, e.otherHID = h.ID, other.ID
	e.svc = appstock.NewService(e.products, e.movements, e.wanted, e.households, e.residents, producttest.NewImages(), passTxRunner{}, func() time.Time { return now }, e.rec)
	return e
}

func qty(t *testing.T, n int32) dstock.Quantity {
	t.Helper()
	q, err := dstock.NewQuantity(n)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func reason(t *testing.T, raw string) dstock.Reason {
	t.Helper()
	r, err := dstock.NewReason(raw)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// addProduct は世帯 hid に最低在庫 1 の商品を作る。
func (e env) addProduct(t *testing.T, hid dhousehold.ID, name string) dproduct.Product {
	t.Helper()
	n, err := dproduct.NewName(name)
	if err != nil {
		t.Fatal(err)
	}
	u, err := dproduct.NewUnit("個")
	if err != nil {
		t.Fatal(err)
	}
	m, err := dproduct.NewMinimumStock(1)
	if err != nil {
		t.Fatal(err)
	}
	p := dproduct.AddCustom(hid, n, barcode.Unlinked(), u, m)
	if err := e.products.Create(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	e.wanted.Add(hid, p.ID)
	return p
}

func (e env) replenish(t *testing.T, actor dresident.ID, pid dproduct.ID, n int32, at time.Time) {
	t.Helper()
	if err := e.svc.Replenish(context.Background(), actor, pid, qty(t, n), at, dstock.Note{}); err != nil {
		t.Fatal(err)
	}
}

func (e env) consume(t *testing.T, actor dresident.ID, pid dproduct.ID, n int32, at time.Time) {
	t.Helper()
	if err := e.svc.Consume(context.Background(), actor, pid, qty(t, n), at, dstock.Note{}); err != nil {
		t.Fatal(err)
	}
}

func (e env) history(t *testing.T, pid dproduct.ID) []appstock.HistoryRow {
	t.Helper()
	rows, err := e.svc.History(context.Background(), e.owner.ID, pid)
	if err != nil {
		t.Fatal(err)
	}
	return rows
}

// viewOf は List から商品 pid の行を探す。無ければ ok が false。
func (e env) viewOf(t *testing.T, pid dproduct.ID) (appstock.StockView, bool) {
	t.Helper()
	vs, err := e.svc.List(context.Background(), e.owner.ID, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range vs {
		if v.Product.Product.ID == pid {
			return v, true
		}
	}
	return appstock.StockView{}, false
}

func (e env) quantityOf(t *testing.T, pid dproduct.ID) int32 {
	t.Helper()
	v, ok := e.viewOf(t, pid)
	if !ok {
		t.Fatalf("product %s not in list", pid)
	}
	return v.Quantity.Int32()
}

func TestReplenish(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")

	note, err := dstock.NewNote("特売")
	if err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Replenish(ctx, e.member.ID, p.ID, qty(t, 3), daysAgo(1), note); err != nil {
		t.Fatal(err)
	}
	rows := e.history(t, p.ID)
	if len(rows) != 1 {
		t.Fatalf("history = %+v, want 1 row", rows)
	}
	r := rows[0]
	if !r.Kind.IsReplenishment() || r.Quantity.Int32() != 3 || r.Effective.Int32() != 3 || r.Note != note || r.Actor.ID != e.member.ID || !r.OccurredAt.Equal(daysAgo(1)) {
		t.Errorf("row = %+v", r)
	}
	if _, _, ok := r.Corrected(); ok {
		t.Error("not corrected but Corrected() ok")
	}
	if got := e.quantityOf(t, p.ID); got != 3 {
		t.Errorf("quantity = %d, want 3", got)
	}

	if err := e.svc.Replenish(ctx, e.viewer.ID, p.ID, qty(t, 1), now, dstock.Note{}); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	if err := e.svc.Replenish(ctx, e.stranger.ID, p.ID, qty(t, 1), now, dstock.Note{}); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
	if err := e.svc.Replenish(ctx, e.owner.ID, dproduct.NewID(), qty(t, 1), now, dstock.Note{}); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unknown product err = %v, want ErrNotFound", err)
	}

	archived := e.addProduct(t, e.hid, "旧商品")
	if err := e.svc.Archive(ctx, e.owner.ID, archived.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Replenish(ctx, e.owner.ID, archived.ID, qty(t, 1), now, dstock.Note{}); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("archived err = %v, want ErrConflict", err)
	}
	if got := len(e.history(t, p.ID)); got != 1 {
		t.Errorf("history len after failures = %d, want 1", got)
	}
}

func TestConsume(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 2, daysAgo(2))

	e.consume(t, e.member.ID, p.ID, 1, daysAgo(1))
	if got := e.quantityOf(t, p.ID); got != 1 {
		t.Errorf("quantity = %d, want 1", got)
	}
	if err := e.svc.Consume(ctx, e.owner.ID, p.ID, qty(t, 2), now, dstock.Note{}); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("insufficient err = %v, want ErrConflict", err)
	}
	if err := e.svc.Consume(ctx, e.viewer.ID, p.ID, qty(t, 1), now, dstock.Note{}); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	if got := e.quantityOf(t, p.ID); got != 1 {
		t.Errorf("quantity after failures = %d, want 1", got)
	}
}

func TestCorrect(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(2))
	e.consume(t, e.owner.ID, p.ID, 3, daysAgo(1))

	consumption := e.history(t, p.ID)[0]
	if !consumption.Kind.IsConsumption() {
		t.Fatalf("newest row = %+v, want consumption", consumption)
	}
	if err := e.svc.Correct(ctx, e.member.ID, consumption.ID, qty(t, 2), reason(t, "数え間違い")); err != nil {
		t.Fatal(err)
	}
	rows := e.history(t, p.ID)
	if len(rows) != 2 {
		t.Fatalf("history = %+v, want 2 rows(訂正は畳み込む)", rows)
	}
	got := rows[0]
	cq, cr, ok := got.Corrected()
	if got.ID != consumption.ID || !ok || cq.Int32() != 2 || cr.String() != "数え間違い" || got.Effective.Int32() != 2 || got.Quantity.Int32() != 3 {
		t.Errorf("corrected row = %+v (corrected %v %v %v)", got, cq, cr, ok)
	}
	if q := e.quantityOf(t, p.ID); q != 3 {
		t.Errorf("quantity = %d, want 3", q)
	}

	// 2 回目の訂正が効く。
	if err := e.svc.Correct(ctx, e.owner.ID, consumption.ID, qty(t, 1), reason(t, "やっぱり 1")); err != nil {
		t.Fatal(err)
	}
	got = e.history(t, p.ID)[0]
	if cq, cr, ok := got.Corrected(); !ok || cq.Int32() != 1 || cr.String() != "やっぱり 1" || got.Effective.Int32() != 1 {
		t.Errorf("second correction row = %+v", got)
	}
	if q := e.quantityOf(t, p.ID); q != 4 {
		t.Errorf("quantity = %d, want 4", q)
	}

	if err := e.svc.Correct(ctx, e.viewer.ID, consumption.ID, qty(t, 1), reason(t, "x")); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	unknown, err := dstock.NewMovementID(9999)
	if err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Correct(ctx, e.owner.ID, unknown, qty(t, 1), reason(t, "x")); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unknown id err = %v, want ErrNotFound", err)
	}

	// 他の世帯の変動。
	otherP := e.addProduct(t, e.otherHID, "よその牛乳")
	e.replenish(t, e.stranger.ID, otherP.ID, 1, daysAgo(1))
	otherRows, err := e.svc.History(ctx, e.stranger.ID, otherP.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Correct(ctx, e.owner.ID, otherRows[0].ID, qty(t, 1), reason(t, "x")); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("other household err = %v, want ErrNotFound", err)
	}
}

func TestArchive(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")

	if err := e.svc.Archive(ctx, e.member.ID, p.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member err = %v, want ErrForbidden", err)
	}
	if err := e.svc.Archive(ctx, e.stranger.ID, p.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}

	e.replenish(t, e.owner.ID, p.ID, 1, daysAgo(1))
	if err := e.svc.Archive(ctx, e.owner.ID, p.ID); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("quantity 1 err = %v, want ErrConflict", err)
	}
	e.consume(t, e.owner.ID, p.ID, 1, now)

	if err := e.svc.Archive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	if _, ok := e.viewOf(t, p.ID); ok {
		t.Error("archived product is still listed")
	}
	stored, err := e.products.FindByID(ctx, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !stored.Status.IsArchived() {
		t.Errorf("status = %s, want archived", stored.Status)
	}

	if err := e.svc.Unarchive(ctx, e.member.ID, p.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("unarchive member err = %v, want ErrForbidden", err)
	}
	if err := e.svc.Unarchive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	if _, ok := e.viewOf(t, p.ID); !ok {
		t.Error("unarchived product is not listed")
	}
}

func TestList(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	milk := e.addProduct(t, e.hid, "牛乳")
	empty := e.addProduct(t, e.hid, "空")
	e.addProduct(t, e.otherHID, "よその商品")
	e.replenish(t, e.member.ID, milk.ID, 10, daysAgo(10))
	e.consume(t, e.owner.ID, milk.ID, 4, daysAgo(5))

	vs, err := e.svc.List(ctx, e.viewer.ID, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	if len(vs) != 2 || vs[0].Product.Product.ID != milk.ID || vs[1].Product.Product.ID != empty.ID {
		t.Fatalf("list = %+v, want [牛乳, 空] in creation order", vs)
	}
	m := vs[0]
	if m.Stock.Product.ID != milk.ID || m.Quantity.Int32() != 6 || !m.Status.IsOK() {
		t.Errorf("milk = qty %d status %s", m.Quantity.Int32(), m.Status)
	}
	if d, ok := m.Forecast(); !ok || d.Int32() != 15 {
		t.Errorf("forecast = %d, %v, want 15", d.Int32(), ok)
	}
	z := vs[1]
	if z.Quantity.Int32() != 0 || !z.Status.IsOut() {
		t.Errorf("empty = qty %d status %s", z.Quantity.Int32(), z.Status)
	}
	if _, ok := z.Forecast(); ok {
		t.Error("empty product has a forecast")
	}
	if _, err := e.svc.List(ctx, e.stranger.ID, e.hid); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}

	// 世帯を抜けた居住者の変動でも表示名が入る。
	h, err := e.households.FindByID(ctx, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	h, err = h.Leave(e.member.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := e.households.Save(ctx, h); err != nil {
		t.Fatal(err)
	}
	rows := e.history(t, milk.ID)
	if len(rows) != 2 || rows[1].Actor.ID != e.member.ID || rows[1].Actor.DisplayName.String() != "member" {
		t.Errorf("rows = %+v, want member as actor of the replenishment", rows)
	}
	if _, err := e.svc.History(ctx, e.stranger.ID, milk.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("history stranger err = %v, want ErrNotFound", err)
	}

	// 居住者が見つからないのはデータ破損なので 404 にしない。
	e.residents.Delete(e.member.ID)
	_, err = e.svc.History(ctx, e.owner.ID, milk.ID)
	if err == nil || errors.Is(err, domain.ErrNotFound) {
		t.Errorf("missing resident err = %v, want non-ErrNotFound error", err)
	}
}

func TestHistoryOrder(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(7))
	e.replenish(t, e.owner.ID, p.ID, 2, now)
	// 3 日前の消費を後から追記する(バックデート)。
	e.consume(t, e.owner.ID, p.ID, 1, daysAgo(3))
	// 今日の補充と同時刻の補充は ID の大きい方が先。
	e.replenish(t, e.owner.ID, p.ID, 4, now)

	rows := e.history(t, p.ID)
	want := []int32{4, 2, 1, 5}
	if len(rows) != len(want) {
		t.Fatalf("history = %+v", rows)
	}
	for i, w := range want {
		if rows[i].Quantity.Int32() != w {
			t.Errorf("rows[%d].Quantity = %d, want %d (rows = %+v)", i, rows[i].Quantity.Int32(), w, rows)
		}
	}
	if !rows[2].Kind.IsConsumption() {
		t.Errorf("rows[2] = %+v, want the backdated consumption", rows[2])
	}
}

func (e env) setWanted(t *testing.T, actor dresident.ID, pid dproduct.ID, on bool) {
	t.Helper()
	if err := e.svc.SetWanted(context.Background(), actor, pid, dstock.WantedOf(on)); err != nil {
		t.Fatal(err)
	}
}

func TestListWantedAndNeed(t *testing.T) {
	e := newEnv(t)
	short := e.addProduct(t, e.hid, "不足")
	enough := e.addProduct(t, e.hid, "十分")
	none := e.addProduct(t, e.hid, "なし")
	e.replenish(t, e.owner.ID, enough.ID, 5, daysAgo(1))
	e.replenish(t, e.owner.ID, none.ID, 5, daysAgo(1))
	e.setWanted(t, e.member.ID, short.ID, true)
	e.setWanted(t, e.member.ID, enough.ID, true)

	v, _ := e.viewOf(t, short.ID)
	if !v.Need.IsShortage() || !v.Wanted.IsWanted() {
		t.Errorf("short: need = %s, wanted = %v", v.Need, v.Wanted.IsWanted())
	}
	v, _ = e.viewOf(t, enough.ID)
	if !v.Need.IsWanted() || !v.Wanted.IsWanted() {
		t.Errorf("enough: need = %s, wanted = %v", v.Need, v.Wanted.IsWanted())
	}
	v, _ = e.viewOf(t, none.ID)
	if !v.Need.IsNone() || v.Wanted.IsWanted() {
		t.Errorf("none: need = %s, wanted = %v", v.Need, v.Wanted.IsWanted())
	}
}

func TestSetWanted(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(1))

	e.setWanted(t, e.member.ID, p.ID, true)
	if v, _ := e.viewOf(t, p.ID); !v.Wanted.IsWanted() {
		t.Error("wanted not set")
	}
	if err := e.svc.SetWanted(ctx, e.viewer.ID, p.ID, dstock.WantedOf(true)); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	if err := e.svc.SetWanted(ctx, e.stranger.ID, p.ID, dstock.WantedOf(true)); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
	if err := e.svc.SetWanted(ctx, e.owner.ID, dproduct.NewID(), dstock.WantedOf(true)); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unknown product err = %v, want ErrNotFound", err)
	}

	e.consume(t, e.owner.ID, p.ID, 5, now)
	if err := e.svc.Archive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.svc.SetWanted(ctx, e.owner.ID, p.ID, dstock.WantedOf(true)); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("archived true err = %v, want ErrConflict", err)
	}
	if err := e.svc.SetWanted(ctx, e.owner.ID, p.ID, dstock.NotWanted); err != nil {
		t.Errorf("archived false err = %v, want nil", err)
	}
}

func TestReplenishClearsWanted(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(2))
	e.setWanted(t, e.owner.ID, p.ID, true)
	e.replenish(t, e.owner.ID, p.ID, 1, daysAgo(1))
	if v, _ := e.viewOf(t, p.ID); v.Wanted.IsWanted() {
		t.Error("replenish should clear wanted")
	}
}

func TestConsumeKeepsWanted(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(2))
	e.setWanted(t, e.owner.ID, p.ID, true)
	e.consume(t, e.owner.ID, p.ID, 1, daysAgo(1))
	if v, _ := e.viewOf(t, p.ID); !v.Wanted.IsWanted() {
		t.Error("consume should keep wanted")
	}
}

func TestArchiveClearsWanted(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")
	e.setWanted(t, e.owner.ID, p.ID, true)
	if err := e.svc.Archive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Unarchive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	if v, _ := e.viewOf(t, p.ID); v.Wanted.IsWanted() {
		t.Error("wanted revived after unarchive")
	}
}

func TestActivity(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	milk := e.addProduct(t, e.hid, "牛乳")
	egg := e.addProduct(t, e.hid, "卵")
	old := e.addProduct(t, e.hid, "旧")

	e.replenish(t, e.owner.ID, milk.ID, 5, daysAgo(3))
	e.consume(t, e.member.ID, milk.ID, 3, daysAgo(1))
	e.replenish(t, e.owner.ID, egg.ID, 10, now)
	e.replenish(t, e.owner.ID, egg.ID, 2, now) // 同時刻は ID 降順
	e.replenish(t, e.owner.ID, old.ID, 1, daysAgo(2))
	e.consume(t, e.owner.ID, old.ID, 1, daysAgo(2))
	if err := e.svc.Archive(ctx, e.owner.ID, old.ID); err != nil {
		t.Fatal(err)
	}
	cons := e.history(t, milk.ID)[0]
	if err := e.svc.Correct(ctx, e.member.ID, cons.ID, qty(t, 2), reason(t, "数え間違い")); err != nil {
		t.Fatal(err)
	}

	rows, err := e.svc.Activity(ctx, e.member.ID, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	// 卵(2)・卵(10)・牛乳の消費(訂正後 2)・牛乳の補充(5)。訂正行・アーカイブ済みは含まない。
	if len(rows) != 4 {
		t.Fatalf("rows = %+v, want 4", rows)
	}
	wantEffective := []int32{2, 10, 2, 5}
	wantName := []string{"卵", "卵", "牛乳", "牛乳"}
	for i, r := range rows {
		if r.Effective.Int32() != wantEffective[i] {
			t.Errorf("rows[%d].Effective = %d, want %d", i, r.Effective.Int32(), wantEffective[i])
		}
		if r.Product.Name.String() != wantName[i] {
			t.Errorf("rows[%d] product = %s, want %s", i, r.Product.Name, wantName[i])
		}
	}
	c := rows[2]
	cq, _, ok := c.Corrected()
	if !c.Kind.IsConsumption() || !ok || cq.Int32() != 2 || c.Quantity.Int32() != 3 {
		t.Errorf("corrected row = %+v", c)
	}
	if c.Actor.ID != e.member.ID {
		t.Errorf("actor = %v, want member", c.Actor.ID)
	}

	if _, err := e.svc.Activity(ctx, e.stranger.ID, e.hid); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
	empty, err := e.svc.Activity(ctx, e.stranger.ID, e.otherHID)
	if err != nil || empty == nil || len(empty) != 0 {
		t.Errorf("empty = %#v, %v, want non-nil empty", empty, err)
	}
}

// wantEvents は発行されたイベントが want と(順番も含めて)一致することを確かめる。
func (e env) wantEvents(t *testing.T, want ...app.Event) {
	t.Helper()
	got := e.rec.Events()
	if len(got) != len(want) {
		t.Fatalf("events = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("events = %v, want %v", got, want)
		}
	}
}

func TestReplenish_PublishesStockChanged(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	if err := e.svc.Replenish(context.Background(), e.member.ID, p.ID, qty(t, 1), now, dstock.Note{}); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.StockChanged{Household: e.hid, Product: p.ID})
}

func TestConsume_PublishesStockChanged(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 3, daysAgo(1))
	if err := e.svc.Consume(context.Background(), e.member.ID, p.ID, qty(t, 1), now, dstock.Note{}); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t,
		app.StockChanged{Household: e.hid, Product: p.ID},
		app.StockChanged{Household: e.hid, Product: p.ID},
	)
}

func TestConsume_ForbiddenPublishesNothing(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	if err := e.svc.Consume(context.Background(), e.viewer.ID, p.ID, qty(t, 1), now, dstock.Note{}); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	e.wantEvents(t)
}

func TestCorrect_PublishesStockChanged(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(1))
	target := e.history(t, p.ID)[0].ID
	if err := e.svc.Correct(context.Background(), e.member.ID, target, qty(t, 4), reason(t, "数え間違い")); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t,
		app.StockChanged{Household: e.hid, Product: p.ID},
		app.StockChanged{Household: e.hid, Product: p.ID},
	)
}

func TestSetWanted_PublishesStockChanged(t *testing.T) {
	e := newEnv(t)
	p := e.addProduct(t, e.hid, "牛乳")
	e.replenish(t, e.owner.ID, p.ID, 5, daysAgo(1))
	e.setWanted(t, e.member.ID, p.ID, true)
	if err := e.svc.SetWanted(context.Background(), e.viewer.ID, p.ID, dstock.WantedOf(true)); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	e.wantEvents(t,
		app.StockChanged{Household: e.hid, Product: p.ID},
		app.StockChanged{Household: e.hid, Product: p.ID},
	)
}

func TestArchive_PublishesProductChanged(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addProduct(t, e.hid, "牛乳")
	if err := e.svc.Archive(ctx, e.member.ID, p.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	e.wantEvents(t)
	if err := e.svc.Archive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Unarchive(ctx, e.owner.ID, p.ID); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t,
		app.ProductChanged{Household: e.hid, Product: p.ID},
		app.ProductChanged{Household: e.hid, Product: p.ID},
	)
}
