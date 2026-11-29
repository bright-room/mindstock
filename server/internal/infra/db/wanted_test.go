package db_test

import (
	"context"
	"errors"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/domain/stock"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func TestWantedSetAndList(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	products := db.NewProductRepository(gdb)
	repo := db.NewWantedRepository(gdb)
	a, b := newHouseholdID(), newHouseholdID()
	pa1 := customProduct(t, a, "牛乳", barcode.Unlinked())
	pa2 := customProduct(t, a, "卵", barcode.Unlinked())
	pb := customProduct(t, b, "米", barcode.Unlinked())
	for _, p := range []product.Product{pa1, pa2, pb} {
		if err := products.Create(ctx, p); err != nil {
			t.Fatal(err)
		}
	}

	if err := repo.Set(ctx, pa1.ID, stock.WantedOf(true)); err != nil {
		t.Fatal(err)
	}
	got, err := repo.ListWanted(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || !got[pa1.ID].IsWanted() {
		t.Errorf("ListWanted(A) = %v, want only pa1", got)
	}
	if got, err := repo.ListWanted(ctx, b); err != nil || len(got) != 0 {
		t.Errorf("ListWanted(B) = %v, %v, want empty", got, err)
	}

	if err := repo.Set(ctx, pa1.ID, stock.NotWanted); err != nil {
		t.Fatal(err)
	}
	if got, err := repo.ListWanted(ctx, a); err != nil || len(got) != 0 {
		t.Errorf("ListWanted(A) after unset = %v, %v, want empty", got, err)
	}
}

func TestWantedSetNotFound(t *testing.T) {
	repo := db.NewWantedRepository(dbtest.New(t))
	err := repo.Set(context.Background(), newProductID(), stock.WantedOf(true))
	if !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
}

func TestProductSaveKeepsWanted(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	products := db.NewProductRepository(gdb)
	repo := db.NewWantedRepository(gdb)
	hid := newHouseholdID()
	p := customProduct(t, hid, "牛乳", barcode.Unlinked())
	if err := products.Create(ctx, p); err != nil {
		t.Fatal(err)
	}
	if err := repo.Set(ctx, p.ID, stock.WantedOf(true)); err != nil {
		t.Fatal(err)
	}
	p.Unit = mustUnit(t, "本")
	if err := products.Save(ctx, p); err != nil {
		t.Fatal(err)
	}
	got, err := repo.ListWanted(ctx, hid)
	if err != nil {
		t.Fatal(err)
	}
	if !got[p.ID].IsWanted() {
		t.Errorf("wanted lost after Save: %v", got)
	}
}
