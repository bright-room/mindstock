package db_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/catalog"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func mustJAN(t *testing.T, s string) barcode.JAN {
	t.Helper()
	j, err := barcode.NewJAN(s)
	if err != nil {
		t.Fatalf("NewJAN(%q): %v", s, err)
	}
	return j
}

// insertCatalogItem はカタログ行を直接 INSERT する(カタログへの書き込み口は無いため)。
func insertCatalogItem(t *testing.T, gdb *gorm.DB, jan, name string) catalog.Item {
	t.Helper()
	id := catalog.NewItemID()
	err := gdb.Exec("INSERT INTO catalog_items (id, jan, name, created_at) VALUES (?, ?, ?, now())",
		uuid.UUID(id), jan, name).Error
	if err != nil {
		t.Fatalf("insert catalog item: %v", err)
	}
	n, err := catalog.NewItemName(name)
	if err != nil {
		t.Fatalf("NewItemName: %v", err)
	}
	return catalog.Item{ID: id, JAN: mustJAN(t, jan), Name: n}
}

func TestCatalogSearch(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewCatalogRepository(gdb)
	insertCatalogItem(t, gdb, "4901234567894", "麦茶パック")
	insertCatalogItem(t, gdb, "4912345678904", "緑茶")
	insertCatalogItem(t, gdb, "4900000000009", "100%オレンジ")
	insertCatalogItem(t, gdb, "4900000000016", "1000ml水")

	tests := []struct {
		name  string
		q     string
		limit int
		want  []string
	}{
		{"部分一致", "麦茶", 20, []string{"麦茶パック"}},
		{"名前順", "茶", 20, []string{"緑茶", "麦茶パック"}},
		{"% は文字どおり", "%", 20, []string{"100%オレンジ"}},
		{"_ は文字どおり", "_", 20, []string{}},
		{"limit", "茶", 1, []string{"緑茶"}},
		{"該当なし", "存在しない", 20, []string{}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			q, err := catalog.NewQuery(tc.q)
			if err != nil {
				t.Fatalf("NewQuery: %v", err)
			}
			limit, err := catalog.NewSearchLimit(tc.limit)
			if err != nil {
				t.Fatalf("NewSearchLimit: %v", err)
			}
			got, err := repo.Search(ctx, q, limit)
			if err != nil {
				t.Fatalf("Search: %v", err)
			}
			if got == nil {
				t.Fatal("Search returned nil slice, want empty slice")
			}
			if len(got) != len(tc.want) {
				t.Fatalf("Search = %d items, want %d (%v)", len(got), len(tc.want), tc.want)
			}
			for i, w := range tc.want {
				if got[i].Name.String() != w {
					t.Errorf("item[%d] = %q, want %q", i, got[i].Name, w)
				}
			}
		})
	}
}

func TestCatalogFindByJAN(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewCatalogRepository(gdb)
	want := insertCatalogItem(t, gdb, "4901234567894", "麦茶パック")

	got, err := repo.FindByJAN(ctx, want.JAN)
	if err != nil {
		t.Fatalf("FindByJAN: %v", err)
	}
	if got != want {
		t.Errorf("FindByJAN = %+v, want %+v", got, want)
	}
	if _, err := repo.FindByJAN(ctx, mustJAN(t, "4912345678904")); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
}

func TestCatalogCreate(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewCatalogRepository(gdb)
	name, err := catalog.NewItemName("お〜いお茶")
	if err != nil {
		t.Fatal(err)
	}
	item := catalog.Item{ID: catalog.NewItemID(), JAN: mustJAN(t, "4901085089019"), Name: name}

	if err := repo.Create(ctx, item); err != nil {
		t.Fatalf("Create: %v", err)
	}
	got, err := repo.FindByJAN(ctx, item.JAN)
	if err != nil || got != item {
		t.Fatalf("FindByJAN = %+v, %v; want %+v", got, err, item)
	}
	dup := catalog.Item{ID: catalog.NewItemID(), JAN: item.JAN, Name: name}
	if err := repo.Create(ctx, dup); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("duplicate JAN error = %v, want ErrConflict", err)
	}
}

func TestCatalogFindByID(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewCatalogRepository(gdb)
	want := insertCatalogItem(t, gdb, "4901234567894", "麦茶パック")

	got, err := repo.FindByID(ctx, want.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got != want {
		t.Errorf("FindByID = %+v, want %+v", got, want)
	}
	if _, err := repo.FindByID(ctx, catalog.NewItemID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
}
