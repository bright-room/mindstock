package db_test

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func newHouseholdID() household.ID { return household.ID(uuid.New()) }

func mustProductName(t *testing.T, s string) product.Name {
	t.Helper()
	n, err := product.NewName(s)
	if err != nil {
		t.Fatalf("NewName: %v", err)
	}
	return n
}

func mustUnit(t *testing.T, s string) product.Unit {
	t.Helper()
	u, err := product.NewUnit(s)
	if err != nil {
		t.Fatalf("NewUnit: %v", err)
	}
	return u
}

func mustMin(t *testing.T, n int32) product.MinimumStock {
	t.Helper()
	m, err := product.NewMinimumStock(n)
	if err != nil {
		t.Fatalf("NewMinimumStock: %v", err)
	}
	return m
}

func customProduct(t *testing.T, hid household.ID, name string, bc barcode.Barcode) product.Product {
	t.Helper()
	return product.AddCustom(hid, mustProductName(t, name), bc, mustUnit(t, "個"), mustMin(t, 1))
}

func TestProductCreateAndFind(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewProductRepository(gdb)
	hid := newHouseholdID()

	item := insertCatalogItem(t, gdb, "4901234567894", "麦茶パック")
	adopted := product.Adopt(hid, item, mustProductName(t, item.Name.String()), mustUnit(t, "袋"), mustMin(t, 3))
	custom := customProduct(t, hid, "自家製ジャム", barcode.Unlinked())
	withJAN := customProduct(t, hid, "手入力JAN", barcode.LinkedTo(mustJAN(t, "4912345678904")))

	for _, p := range []product.Product{adopted, custom, withJAN} {
		if err := repo.Create(ctx, p); err != nil {
			t.Fatalf("Create: %v", err)
		}
	}
	for _, want := range []product.Product{adopted, custom, withJAN} {
		got, err := repo.FindByID(ctx, want.ID)
		if err != nil {
			t.Fatalf("FindByID: %v", err)
		}
		if got != want {
			t.Errorf("FindByID = %+v, want %+v", got, want)
		}
	}
	if _, err := repo.FindByID(ctx, product.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
}

func TestProductFindByIDForUpdate(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewProductRepository(gdb)
	want := customProduct(t, newHouseholdID(), "牛乳", barcode.Unlinked())
	if err := repo.Create(ctx, want); err != nil {
		t.Fatalf("Create: %v", err)
	}
	err := db.Tx{DB: gdb}.InTx(ctx, func(ctx context.Context) error {
		got, err := repo.FindByIDForUpdate(ctx, want.ID)
		if err != nil {
			return err
		}
		if got != want {
			t.Errorf("FindByIDForUpdate = %+v, want %+v", got, want)
		}
		if _, err := repo.FindByIDForUpdate(ctx, product.NewID()); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("error = %v, want ErrNotFound", err)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("tx: %v", err)
	}
}

func TestProductCreateDuplicateJAN(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewProductRepository(gdb)
	hid := newHouseholdID()
	jan := barcode.LinkedTo(mustJAN(t, "4901234567894"))

	first := customProduct(t, hid, "一件目", jan)
	dup := customProduct(t, hid, "二件目", jan)
	other := customProduct(t, hid, "別の商品", barcode.LinkedTo(mustJAN(t, "4912345678904")))

	err := db.Tx{DB: gdb}.InTx(ctx, func(ctx context.Context) error {
		if err := repo.Create(ctx, first); err != nil {
			return err
		}
		if err := repo.Create(ctx, dup); !errors.Is(err, domain.ErrConflict) {
			t.Errorf("duplicate Create error = %v, want ErrConflict", err)
		}
		// 衝突してもトランザクションは壊れず、続けて作れる。
		return repo.Create(ctx, other)
	})
	if err != nil {
		t.Fatalf("tx: %v", err)
	}
	if _, err := repo.FindByID(ctx, dup.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("dup should not be stored: %v", err)
	}
	if _, err := repo.FindByID(ctx, other.ID); err != nil {
		t.Errorf("other not stored: %v", err)
	}

	t.Run("別の世帯なら同じ JAN でも作れる", func(t *testing.T) {
		p := customProduct(t, newHouseholdID(), "別世帯", jan)
		if err := repo.Create(ctx, p); err != nil {
			t.Errorf("Create: %v", err)
		}
	})
	t.Run("JAN 無しは何件でも作れる", func(t *testing.T) {
		for _, n := range []string{"無し1", "無し2", "無し3"} {
			if err := repo.Create(ctx, customProduct(t, hid, n, barcode.Unlinked())); err != nil {
				t.Errorf("Create %s: %v", n, err)
			}
		}
	})
}

func TestProductSaveDuplicateJAN(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewProductRepository(gdb)
	hid := newHouseholdID()
	jan := barcode.LinkedTo(mustJAN(t, "4901234567894"))
	first := customProduct(t, hid, "一件目", jan)
	second := customProduct(t, hid, "二件目", barcode.Unlinked())
	for _, p := range []product.Product{first, second} {
		if err := repo.Create(ctx, p); err != nil {
			t.Fatalf("Create: %v", err)
		}
	}

	// 本番と同じく、トランザクション内でロックして読んでから保存する
	err := db.Tx{DB: gdb}.InTx(ctx, func(ctx context.Context) error {
		current, err := repo.FindByIDForUpdate(ctx, second.ID)
		if err != nil {
			return err
		}
		return repo.Save(ctx, current.ChangeSettings(current.Name, jan, current.Unit, current.MinimumStock))
	})
	if !errors.Is(err, domain.ErrConflict) {
		t.Errorf("tx error = %v, want ErrConflict", err)
	}
	got, err := repo.FindByID(ctx, second.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got != second {
		t.Errorf("after failed Save = %+v, want %+v", got, second)
	}
}

// 重複 JAN の保証が部分ユニークインデックスによることを確認する。
func TestProductHouseholdJANIndexIsPartial(t *testing.T) {
	gdb := dbtest.New(t)
	var def string
	err := gdb.Raw("SELECT indexdef FROM pg_indexes WHERE tablename = 'products' AND indexname = 'products_household_jan'").Scan(&def).Error
	if err != nil {
		t.Fatalf("query index: %v", err)
	}
	if !strings.Contains(def, "UNIQUE") || !strings.Contains(def, "household_id, jan") || !strings.Contains(def, "WHERE") {
		t.Errorf("indexdef = %q, want partial unique index on (household_id, jan)", def)
	}
}

func TestProductListByHousehold(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewProductRepository(gdb)
	hid, other := newHouseholdID(), newHouseholdID()

	empty, err := repo.ListByHousehold(ctx, hid, product.StatusActive)
	if err != nil {
		t.Fatalf("ListByHousehold: %v", err)
	}
	if empty == nil || len(empty) != 0 {
		t.Errorf("empty list = %#v, want non-nil empty slice", empty)
	}

	a := customProduct(t, hid, "A", barcode.Unlinked())
	b := customProduct(t, hid, "B", barcode.Unlinked())
	c := customProduct(t, hid, "C", barcode.Unlinked())
	o := customProduct(t, other, "他世帯", barcode.Unlinked())
	for _, p := range []product.Product{a, b, o, c} {
		if err := repo.Create(ctx, p); err != nil {
			t.Fatalf("Create: %v", err)
		}
	}
	got, err := repo.ListByHousehold(ctx, hid, product.StatusActive)
	if err != nil {
		t.Fatalf("ListByHousehold: %v", err)
	}
	want := []product.Product{a, b, c}
	if len(got) != len(want) {
		t.Fatalf("got %d products, want %d", len(got), len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("got[%d] = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestProductSave(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewProductRepository(gdb)
	p := customProduct(t, newHouseholdID(), "牛乳", barcode.Unlinked())
	if err := repo.Create(ctx, p); err != nil {
		t.Fatalf("Create: %v", err)
	}

	key, err := product.NewImageKey(strings.Repeat("ab", 32))
	if err != nil {
		t.Fatalf("NewImageKey: %v", err)
	}
	// 名前・JAN の変更も保存される。150 文字の名前が入ること
	updated := p.ChangeSettings(mustProductName(t, strings.Repeat("乳", 150)), barcode.LinkedTo(mustJAN(t, "4901234567894")), mustUnit(t, "本"), mustMin(t, 5)).ChangeImage(key)
	if err := repo.Save(ctx, updated); err != nil {
		t.Fatalf("Save: %v", err)
	}
	got, err := repo.FindByID(ctx, p.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got != updated {
		t.Errorf("after Save = %+v, want %+v", got, updated)
	}

	// JAN を外すと NULL に戻る
	removed := updated.RemoveImage().ChangeSettings(updated.Name, barcode.Unlinked(), updated.Unit, updated.MinimumStock)
	if err := repo.Save(ctx, removed); err != nil {
		t.Fatalf("Save: %v", err)
	}
	got, err = repo.FindByID(ctx, p.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got != removed {
		t.Errorf("after remove = %+v, want %+v", got, removed)
	}

	missing := customProduct(t, newHouseholdID(), "無い", barcode.Unlinked())
	if err := repo.Save(ctx, missing); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("Save missing error = %v, want ErrNotFound", err)
	}
}

func TestProductRepository_Status(t *testing.T) {
	ctx := context.Background()
	repo := db.NewProductRepository(dbtest.New(t))
	hid := newHouseholdID()
	p := customProduct(t, hid, "牛乳", barcode.Unlinked())
	if err := repo.Create(ctx, p); err != nil {
		t.Fatal(err)
	}
	if err := repo.Save(ctx, p.Archive()); err != nil {
		t.Fatal(err)
	}

	active, err := repo.ListByHousehold(ctx, hid, product.StatusActive)
	if err != nil || len(active) != 0 {
		t.Errorf("採用中 = %v, %v, want 0 件", active, err)
	}
	archived, err := repo.ListByHousehold(ctx, hid, product.StatusArchived)
	if err != nil || len(archived) != 1 {
		t.Fatalf("アーカイブ済み = %v, %v, want 1 件", archived, err)
	}
	got, err := repo.FindByID(ctx, p.ID)
	if err != nil || !got.Status.IsArchived() {
		t.Errorf("FindByID Status = %v, %v, want archived", got.Status, err)
	}

	if err := repo.Save(ctx, got.Unarchive()); err != nil {
		t.Fatal(err)
	}
	active, _ = repo.ListByHousehold(ctx, hid, product.StatusActive)
	if len(active) != 1 {
		t.Errorf("復元後の採用中 = %d, want 1", len(active))
	}
}
