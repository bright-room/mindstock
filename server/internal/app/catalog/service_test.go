package catalog_test

import (
	"context"
	"errors"
	"testing"

	appcatalog "github.com/bright-room/mindstock/server/internal/app/catalog"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
)

func item(t *testing.T, jan, name string) dcatalog.Item {
	t.Helper()
	j, err := barcode.NewJAN(jan)
	if err != nil {
		t.Fatal(err)
	}
	n, err := dcatalog.NewItemName(name)
	if err != nil {
		t.Fatal(err)
	}
	return dcatalog.Item{ID: dcatalog.NewItemID(), JAN: j, Name: n}
}

func TestLookupByJAN(t *testing.T) {
	repo := producttest.NewCatalog()
	milk := item(t, "4901234567894", "牛乳")
	repo.Seed(milk)
	svc := appcatalog.NewService(repo)
	ctx := context.Background()

	got, err := svc.LookupByJAN(ctx, milk.JAN)
	if err != nil || got != milk {
		t.Fatalf("hit = %v, %v", got, err)
	}
	unknown, err := barcode.NewJAN("4900000000009")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.LookupByJAN(ctx, unknown); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("miss err = %v, want ErrNotFound", err)
	}
}

func TestSearch(t *testing.T) {
	repo := producttest.NewCatalog()
	repo.Seed(item(t, "4901234567894", "牛乳"), item(t, "4900000000009", "豆乳"), item(t, "4900000000016", "卵"))
	svc := appcatalog.NewService(repo)

	q, _ := dcatalog.NewQuery("乳")
	limit, _ := dcatalog.NewSearchLimit(1)
	got, err := svc.Search(context.Background(), q, limit)
	if err != nil || len(got) != 1 {
		t.Fatalf("search = %v, %v; want 1 item (limit passed through)", got, err)
	}
}
