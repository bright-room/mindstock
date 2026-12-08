package product_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	"github.com/bright-room/mindstock/server/internal/app/apptest"
	appcatalog "github.com/bright-room/mindstock/server/internal/app/catalog"
	"github.com/bright-room/mindstock/server/internal/app/household/householdtest"
	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	"github.com/bright-room/mindstock/server/internal/app/stock/stocktest"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
)

var fixedNow = time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)

type passTxRunner struct{}

func (passTxRunner) InTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return fn(ctx)
}

var _ appcatalog.Repository = (*producttest.Catalog)(nil)

type env struct {
	svc      *appproduct.Service
	products *producttest.Products
	images   *producttest.Images
	catalog  *producttest.Catalog
	rec      *apptest.Recorder
	moves    *stocktest.Movements

	owner, member, viewer, stranger dresident.Resident
	hid                             dhousehold.ID
	otherHID                        dhousehold.ID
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
		products: producttest.NewProducts(),
		images:   producttest.NewImages(),
		catalog:  producttest.NewCatalog(),
		rec:      &apptest.Recorder{},
		moves:    stocktest.NewMovements(),
		owner:    newResident(t, "owner"),
		member:   newResident(t, "member"),
		viewer:   newResident(t, "viewer"),
		stranger: newResident(t, "stranger"),
	}
	hs := householdtest.NewHouseholds()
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
		if err := hs.Create(context.Background(), x); err != nil {
			t.Fatal(err)
		}
	}
	e.hid, e.otherHID = h.ID, other.ID
	e.svc = appproduct.NewService(e.products, hs, e.catalog, e.moves, e.images, passTxRunner{}, func() time.Time { return fixedNow }, e.rec)
	return e
}

func name(t *testing.T, raw string) dproduct.Name {
	t.Helper()
	n, err := dproduct.NewName(raw)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func unit(t *testing.T, raw string) dproduct.Unit {
	t.Helper()
	u, err := dproduct.NewUnit(raw)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func minStock(t *testing.T, n int32) dproduct.MinimumStock {
	t.Helper()
	m, err := dproduct.NewMinimumStock(n)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func pname(t *testing.T, raw string) dproduct.Name {
	t.Helper()
	n, err := dproduct.NewName(raw)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func mustJAN(t *testing.T, raw string) barcode.JAN {
	t.Helper()
	j, err := barcode.NewJAN(raw)
	if err != nil {
		t.Fatal(err)
	}
	return j
}

func (e env) seedItem(t *testing.T, jan, name string) dcatalog.Item {
	t.Helper()
	j, err := barcode.NewJAN(jan)
	if err != nil {
		t.Fatal(err)
	}
	n, err := dcatalog.NewItemName(name)
	if err != nil {
		t.Fatal(err)
	}
	it := dcatalog.Item{ID: dcatalog.NewItemID(), JAN: j, Name: n}
	e.catalog.Seed(it)
	return it
}

func (e env) addCustom(t *testing.T, name string) appproduct.View {
	t.Helper()
	v, err := e.svc.AddCustom(context.Background(), e.owner.ID, e.hid, pname(t, name), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), dstock.NoInitialQuantity())
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func TestAdopt(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	milk := e.seedItem(t, "4901234567894", "牛乳")

	// 採用時に利用者が直した名前で作られる
	v, err := e.svc.Adopt(ctx, e.member.ID, e.hid, milk.ID, name(t, "低脂肪乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity())
	if err != nil {
		t.Fatal(err)
	}
	if v.Product.Name.String() != "低脂肪乳" {
		t.Errorf("name = %q, want 低脂肪乳", v.Product.Name)
	}
	if jan, ok := v.Product.Barcode.JAN(); !ok || jan != milk.JAN {
		t.Errorf("jan = %v, %v; want catalog jan", jan, ok)
	}
	if id, ok := v.Product.Origin.CatalogItemID(); !ok || id != milk.ID {
		t.Errorf("origin = %v, %v; want catalog item", id, ok)
	}

	if _, err := e.svc.Adopt(ctx, e.viewer.ID, e.hid, milk.ID, name(t, "牛乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	if _, err := e.svc.Adopt(ctx, e.stranger.ID, e.hid, milk.ID, name(t, "牛乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
	if _, err := e.svc.Adopt(ctx, e.member.ID, e.hid, dcatalog.NewItemID(), name(t, "牛乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unknown catalog item err = %v, want ErrNotFound", err)
	}
	if _, err := e.svc.Adopt(ctx, e.member.ID, e.hid, milk.ID, name(t, "牛乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("second adopt err = %v, want ErrConflict", err)
	}
}

func TestAddCustom(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()

	v, err := e.svc.AddCustom(ctx, e.member.ID, e.hid, pname(t, "手作りジャム"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), dstock.NoInitialQuantity())
	if err != nil {
		t.Fatal(err)
	}
	if v.Product.Name.String() != "手作りジャム" || v.Product.HouseholdID != e.hid {
		t.Errorf("product = %+v", v.Product)
	}
	if _, err := e.svc.AddCustom(ctx, e.viewer.ID, e.hid, pname(t, "x"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	if _, err := e.svc.AddCustom(ctx, e.stranger.ID, e.hid, pname(t, "x"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
}

func TestList(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	plain := e.addCustom(t, "画像なし")
	withImage := e.addCustom(t, "画像あり")
	uploaded, err := e.svc.UploadImage(ctx, e.owner.ID, withImage.Product.ID, strings.NewReader("img"))
	if err != nil {
		t.Fatal(err)
	}
	key, _ := uploaded.Product.Image.Key()

	got, err := e.svc.List(ctx, e.viewer.ID, e.hid, dproduct.StatusActive)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Product.ID != plain.Product.ID || got[1].Product.ID != withImage.Product.ID {
		t.Fatalf("list = %+v, want 2 products in creation order", got)
	}
	if _, ok := got[0].ImageURL(); ok {
		t.Error("product without image has a url")
	}
	url, ok := got[1].ImageURL()
	if !ok || url.String() != "https://images.test/"+key.String() {
		t.Errorf("url = %q, %v", url, ok)
	}
	if _, err := e.svc.List(ctx, e.stranger.ID, e.hid, dproduct.StatusActive); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}

	// 状態で絞り込む。
	if err := e.products.Save(ctx, plain.Product.Archive()); err != nil {
		t.Fatal(err)
	}
	archived, err := e.svc.List(ctx, e.viewer.ID, e.hid, dproduct.StatusArchived)
	if err != nil {
		t.Fatal(err)
	}
	if len(archived) != 1 || archived[0].Product.ID != plain.Product.ID {
		t.Errorf("archived = %+v, want only %s", archived, plain.Product.Name)
	}
	active, err := e.svc.List(ctx, e.viewer.ID, e.hid, dproduct.StatusActive)
	if err != nil {
		t.Fatal(err)
	}
	if len(active) != 1 || active[0].Product.ID != withImage.Product.ID {
		t.Errorf("active = %+v, want only %s", active, withImage.Product.Name)
	}
}

func TestChangeSettings(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addCustom(t, "卵")

	v, err := e.svc.ChangeSettings(ctx, e.owner.ID, p.Product.ID, name(t, "うずら卵"), barcode.Unlinked(), unit(t, "パック"), minStock(t, 3))
	if err != nil {
		t.Fatal(err)
	}
	if v.Product.Name.String() != "うずら卵" || v.Product.Unit.String() != "パック" || v.Product.MinimumStock.Int32() != 3 {
		t.Errorf("settings = %v %v %v", v.Product.Name, v.Product.Unit, v.Product.MinimumStock.Int32())
	}
	saved, _ := e.products.FindByID(ctx, p.Product.ID)
	if saved.Name.String() != "うずら卵" || saved.Unit.String() != "パック" {
		t.Errorf("not saved: %v %v", saved.Name, saved.Unit)
	}

	if _, err := e.svc.ChangeSettings(ctx, e.member.ID, p.Product.ID, name(t, "牛乳"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1)); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member err = %v, want ErrForbidden", err)
	}
	if _, err := e.svc.ChangeSettings(ctx, e.stranger.ID, p.Product.ID, name(t, "牛乳"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1)); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
	if _, err := e.svc.ChangeSettings(ctx, e.owner.ID, dproduct.NewID(), name(t, "牛乳"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1)); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unknown product err = %v, want ErrNotFound", err)
	}
}

func TestChangeSettings_JAN(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	milk := e.addCustom(t, "牛乳")
	egg := e.addCustom(t, "卵")
	jan := barcode.LinkedTo(mustJAN(t, "4901234567894"))

	if _, err := e.svc.ChangeSettings(ctx, e.owner.ID, milk.Product.ID, name(t, "牛乳"), jan, unit(t, "個"), minStock(t, 1)); err != nil {
		t.Fatal(err)
	}
	saved, _ := e.products.FindByID(ctx, milk.Product.ID)
	if saved.Barcode != jan {
		t.Errorf("jan not saved: %+v", saved.Barcode)
	}
	// 自分と同じ JAN のままの保存は重複にならない
	if _, err := e.svc.ChangeSettings(ctx, e.owner.ID, milk.Product.ID, name(t, "低脂肪乳"), jan, unit(t, "個"), minStock(t, 1)); err != nil {
		t.Errorf("same jan err = %v", err)
	}
	if _, err := e.svc.ChangeSettings(ctx, e.owner.ID, egg.Product.ID, name(t, "卵"), jan, unit(t, "個"), minStock(t, 1)); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("duplicate jan err = %v, want ErrConflict", err)
	}
}

func TestUploadImage(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addCustom(t, "卵")

	if _, err := e.svc.UploadImage(ctx, e.member.ID, p.Product.ID, strings.NewReader("img")); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("member err = %v, want ErrForbidden", err)
	}
	if _, err := e.svc.UploadImage(ctx, e.stranger.ID, p.Product.ID, strings.NewReader("img")); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("stranger err = %v, want ErrNotFound", err)
	}
	if n := e.images.StoreCalls(); n != 0 {
		t.Fatalf("Store called %d times for unauthorized actors, want 0", n)
	}

	e.images.FailStoreWith(domain.ErrValidation)
	if _, err := e.svc.UploadImage(ctx, e.owner.ID, p.Product.ID, strings.NewReader("bad")); !errors.Is(err, domain.ErrValidation) {
		t.Fatalf("store failure err = %v, want ErrValidation", err)
	}
	saved, _ := e.products.FindByID(ctx, p.Product.ID)
	if _, ok := saved.Image.Key(); ok {
		t.Fatal("product changed after Store failure")
	}

	e.images.FailStoreWith(nil)
	v, err := e.svc.UploadImage(ctx, e.owner.ID, p.Product.ID, strings.NewReader("img"))
	if err != nil {
		t.Fatal(err)
	}
	key, ok := v.Product.Image.Key()
	if !ok {
		t.Fatal("no image key on result")
	}
	if url, ok := v.ImageURL(); !ok || url.String() != "https://images.test/"+key.String() {
		t.Errorf("url = %q, %v", url, ok)
	}
	saved, _ = e.products.FindByID(ctx, p.Product.ID)
	if k, ok := saved.Image.Key(); !ok || k != key {
		t.Errorf("saved key = %v, %v", k, ok)
	}
}

func TestRemoveImage(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addCustom(t, "卵")
	if _, err := e.svc.UploadImage(ctx, e.owner.ID, p.Product.ID, strings.NewReader("img")); err != nil {
		t.Fatal(err)
	}

	if _, err := e.svc.RemoveImage(ctx, e.member.ID, p.Product.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("member err = %v, want ErrForbidden", err)
	}
	v, err := e.svc.RemoveImage(ctx, e.owner.ID, p.Product.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := v.ImageURL(); ok {
		t.Error("url remains after remove")
	}
	saved, _ := e.products.FindByID(ctx, p.Product.ID)
	if _, ok := saved.Image.Key(); ok {
		t.Error("image key remains after remove")
	}
}

func TestAdopt_PublishesProductChanged(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	milk := e.seedItem(t, "4901234567894", "牛乳")
	if _, err := e.svc.Adopt(ctx, e.viewer.ID, e.hid, milk.ID, name(t, "牛乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity()); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	if got := e.rec.Events(); len(got) != 0 {
		t.Fatalf("events = %v, want none", got)
	}
	v, err := e.svc.Adopt(ctx, e.member.ID, e.hid, milk.ID, name(t, "牛乳"), unit(t, "本"), minStock(t, 2), dstock.NoInitialQuantity())
	if err != nil {
		t.Fatal(err)
	}
	e.wantProductChanged(t, v.Product.ID)
}

func TestAddCustom_PublishesProductChanged(t *testing.T) {
	e := newEnv(t)
	p := e.addCustom(t, "卵")
	e.wantProductChanged(t, p.Product.ID)
}

func TestChangeSettings_PublishesProductChanged(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addCustom(t, "卵")
	if _, err := e.svc.ChangeSettings(ctx, e.member.ID, p.Product.ID, name(t, "牛乳"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1)); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	e.wantProductChanged(t, p.Product.ID)
	if _, err := e.svc.ChangeSettings(ctx, e.owner.ID, p.Product.ID, name(t, "牛乳"), barcode.Unlinked(), unit(t, "パック"), minStock(t, 3)); err != nil {
		t.Fatal(err)
	}
	e.wantProductChanged(t, p.Product.ID, p.Product.ID)
}

func TestImage_PublishesProductChanged(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	p := e.addCustom(t, "卵")
	if _, err := e.svc.UploadImage(ctx, e.owner.ID, p.Product.ID, strings.NewReader("img")); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.RemoveImage(ctx, e.owner.ID, p.Product.ID); err != nil {
		t.Fatal(err)
	}
	e.wantProductChanged(t, p.Product.ID, p.Product.ID, p.Product.ID)
}

// wantProductChanged は addCustom などで先に発行された分も含め、世帯 hid の ProductChanged が pids の順で発行されたことを確かめる。
func (e env) wantProductChanged(t *testing.T, pids ...dproduct.ID) {
	t.Helper()
	got := e.rec.Events()
	want := make([]app.Event, len(pids))
	for i, pid := range pids {
		want[i] = app.ProductChanged{Household: e.hid, Product: pid}
	}
	if len(got) != len(want) {
		t.Fatalf("events = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("events = %v, want %v", got, want)
		}
	}
}

func initial(t *testing.T, n int32) dstock.InitialQuantity {
	t.Helper()
	q, err := dstock.NewInitialQuantity(n)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

// wantInitialReplenishment は商品に初期在庫の補充が 1 件だけ記録されていることを確かめる。
func (e env) wantInitialReplenishment(t *testing.T, pid dproduct.ID, actor dresident.ID, n int32) {
	t.Helper()
	ms, err := e.moves.ListByProduct(context.Background(), pid)
	if err != nil {
		t.Fatal(err)
	}
	list := ms.List()
	if len(list) != 1 {
		t.Fatalf("movements = %d, want 1", len(list))
	}
	m := list[0]
	if !m.Kind().IsReplenishment() || m.Quantity().Int32() != n || !m.OccurredAt().Equal(fixedNow) || m.Actor() != actor {
		t.Errorf("movement = %+v", m)
	}
}

func (e env) wantProductAndStockChanged(t *testing.T, pid dproduct.ID) {
	t.Helper()
	want := []app.Event{
		app.ProductChanged{Household: e.hid, Product: pid},
		app.StockChanged{Household: e.hid, Product: pid},
	}
	got := e.rec.Events()
	if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("events = %v, want %v", got, want)
	}
}

func TestAdopt_WithInitialQuantity(t *testing.T) {
	e := newEnv(t)
	milk := e.seedItem(t, "4901234567894", "牛乳")
	v, err := e.svc.Adopt(context.Background(), e.member.ID, e.hid, milk.ID, name(t, "牛乳"), unit(t, "本"), minStock(t, 2), initial(t, 3))
	if err != nil {
		t.Fatal(err)
	}
	e.wantInitialReplenishment(t, v.Product.ID, e.member.ID, 3)
	e.wantProductAndStockChanged(t, v.Product.ID)
}

func TestAddCustom_WithInitialQuantity(t *testing.T) {
	e := newEnv(t)
	v, err := e.svc.AddCustom(context.Background(), e.member.ID, e.hid, pname(t, "卵"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), initial(t, 2))
	if err != nil {
		t.Fatal(err)
	}
	e.wantInitialReplenishment(t, v.Product.ID, e.member.ID, 2)
	e.wantProductAndStockChanged(t, v.Product.ID)
}

func TestAddCustom_NoInitialQuantity(t *testing.T) {
	e := newEnv(t)
	v, err := e.svc.AddCustom(context.Background(), e.member.ID, e.hid, pname(t, "卵"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), initial(t, 0))
	if err != nil {
		t.Fatal(err)
	}
	ms, err := e.moves.ListByProduct(context.Background(), v.Product.ID)
	if err != nil {
		t.Fatal(err)
	}
	if n := len(ms.List()); n != 0 {
		t.Errorf("movements = %d, want 0", n)
	}
	e.wantProductChanged(t, v.Product.ID)
}

func TestAddCustom_InitialQuantityForbidden(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	if _, err := e.svc.AddCustom(ctx, e.viewer.ID, e.hid, pname(t, "卵"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), initial(t, 2)); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer err = %v, want ErrForbidden", err)
	}
	if _, err := e.svc.AddCustom(ctx, e.stranger.ID, e.hid, pname(t, "卵"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), initial(t, 2)); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("stranger err = %v, want ErrNotFound", err)
	}
	ps, err := e.products.ListByHousehold(ctx, e.hid, dproduct.StatusActive)
	if err != nil {
		t.Fatal(err)
	}
	if len(ps) != 0 {
		t.Errorf("products = %d, want 0", len(ps))
	}
	if got := e.rec.Events(); len(got) != 0 {
		t.Errorf("events = %v, want none", got)
	}
}

// failingMovements は追記が必ず失敗する MovementAppender。
type failingMovements struct{}

var errAppend = errors.New("append failed")

func (failingMovements) Append(context.Context, dproduct.ID, dstock.Movement) (dstock.MovementID, error) {
	return dstock.MovementID{}, errAppend
}

func TestAddCustom_AppendFails(t *testing.T) {
	e := newEnv(t)
	hs := householdtest.NewHouseholds()
	hn, err := dhousehold.NewName("我が家")
	if err != nil {
		t.Fatal(err)
	}
	h := dhousehold.Create(hn, e.owner)
	if err := hs.Create(context.Background(), h); err != nil {
		t.Fatal(err)
	}
	svc := appproduct.NewService(e.products, hs, e.catalog, failingMovements{}, e.images, passTxRunner{}, time.Now, e.rec)
	if _, err := svc.AddCustom(context.Background(), e.owner.ID, h.ID, pname(t, "卵"), barcode.Unlinked(), unit(t, "個"), minStock(t, 1), initial(t, 2)); !errors.Is(err, errAppend) {
		t.Errorf("err = %v, want errAppend", err)
	}
	if got := e.rec.Events(); len(got) != 0 {
		t.Errorf("events = %v, want none", got)
	}
	// 初期在庫なしなら追記しないので成功する
	if _, err := svc.AddCustom(context.Background(), e.owner.ID, h.ID, pname(t, "牛乳"), barcode.Unlinked(), unit(t, "本"), minStock(t, 1), dstock.NoInitialQuantity()); err != nil {
		t.Errorf("no initial err = %v", err)
	}
}
