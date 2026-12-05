package catalog_test

import (
	"context"
	"errors"
	"fmt"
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

// source は外部の情報源のフェイク。names にある JAN だけ見つかり、err があればそれを返す。呼ばれた回数を数える。
type source struct {
	names map[barcode.JAN]string
	err   error
	calls int
}

func (s *source) LookupByJAN(_ context.Context, j barcode.JAN) (dcatalog.ItemName, error) {
	s.calls++
	if s.err != nil {
		return dcatalog.ItemName{}, s.err
	}
	raw, ok := s.names[j]
	if !ok {
		return dcatalog.ItemName{}, fmt.Errorf("%w: external", domain.ErrNotFound)
	}
	return dcatalog.NewItemName(raw)
}

func mustJAN(t *testing.T, s string) barcode.JAN {
	t.Helper()
	j, err := barcode.NewJAN(s)
	if err != nil {
		t.Fatal(err)
	}
	return j
}

func TestLookupByJAN_CatalogHit(t *testing.T) {
	repo := producttest.NewCatalog()
	milk := item(t, "4901234567894", "牛乳")
	repo.Seed(milk)
	src := &source{}
	svc := appcatalog.NewService(repo, src)

	got, err := svc.LookupByJAN(context.Background(), milk.JAN)
	if err != nil || got != milk {
		t.Fatalf("hit = %v, %v", got, err)
	}
	if src.calls != 0 {
		t.Errorf("external called %d times, want 0", src.calls)
	}
}

// カタログに無ければ外部で引き、カタログに保存する。2 回目はカタログから返し、外部を呼ばない。
func TestLookupByJAN_ExternalHitIsSaved(t *testing.T) {
	repo := producttest.NewCatalog()
	tea := mustJAN(t, "4901085089019")
	src := &source{names: map[barcode.JAN]string{tea: "お〜いお茶"}}
	svc := appcatalog.NewService(repo, src)
	ctx := context.Background()

	got, err := svc.LookupByJAN(ctx, tea)
	if err != nil || got.JAN != tea || got.Name.String() != "お〜いお茶" {
		t.Fatalf("first = %v, %v", got, err)
	}
	saved, err := repo.FindByJAN(ctx, tea)
	if err != nil || saved != got {
		t.Fatalf("saved = %v, %v; want %v", saved, err, got)
	}
	again, err := svc.LookupByJAN(ctx, tea)
	if err != nil || again != got {
		t.Fatalf("second = %v, %v", again, err)
	}
	if src.calls != 1 {
		t.Errorf("external called %d times, want 1", src.calls)
	}
}

// どちらにも無い JAN は保存しない(後から出品されたら引けるように)。
func TestLookupByJAN_MissIsNotSaved(t *testing.T) {
	repo := producttest.NewCatalog()
	src := &source{}
	svc := appcatalog.NewService(repo, src)
	ctx := context.Background()
	unknown := mustJAN(t, "4900000000009")

	for range 2 {
		if _, err := svc.LookupByJAN(ctx, unknown); !errors.Is(err, domain.ErrNotFound) {
			t.Fatalf("err = %v, want ErrNotFound", err)
		}
	}
	if src.calls != 2 {
		t.Errorf("external called %d times, want 2", src.calls)
	}
}

// 外部の障害は商品追加を止めないよう ErrNotFound にする。
func TestLookupByJAN_ExternalFailureIsNotFound(t *testing.T) {
	svc := appcatalog.NewService(producttest.NewCatalog(), &source{err: errors.New("status 429")})

	if _, err := svc.LookupByJAN(context.Background(), mustJAN(t, "4901085089019")); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
}

// 同じ JAN の照会が同時に走って先に保存されていたら、保存済みのものを返す。
func TestLookupByJAN_ConcurrentSaveReturnsExisting(t *testing.T) {
	tea := mustJAN(t, "4901085089019")
	existing := item(t, "4901085089019", "お〜いお茶(先に保存)")
	repo := &racingCatalog{Catalog: producttest.NewCatalog(), existing: existing}
	svc := appcatalog.NewService(repo, &source{names: map[barcode.JAN]string{tea: "お〜いお茶"}})

	got, err := svc.LookupByJAN(context.Background(), tea)
	if err != nil || got != existing {
		t.Fatalf("got = %v, %v; want %v", got, err, existing)
	}
}

// racingCatalog は最初の FindByJAN の直後に別の照会が existing を保存した状況を再現する。
type racingCatalog struct {
	*producttest.Catalog
	existing dcatalog.Item
	looked   bool
}

func (r *racingCatalog) FindByJAN(ctx context.Context, j barcode.JAN) (dcatalog.Item, error) {
	item, err := r.Catalog.FindByJAN(ctx, j)
	if !r.looked {
		r.looked = true
		r.Seed(r.existing)
	}
	return item, err
}

func TestSearch(t *testing.T) {
	repo := producttest.NewCatalog()
	repo.Seed(item(t, "4901234567894", "牛乳"), item(t, "4900000000009", "豆乳"), item(t, "4900000000016", "卵"))
	svc := appcatalog.NewService(repo, appcatalog.NoProductSource{})

	q, _ := dcatalog.NewQuery("乳")
	limit, _ := dcatalog.NewSearchLimit(1)
	got, err := svc.Search(context.Background(), q, limit)
	if err != nil || len(got) != 1 {
		t.Fatalf("search = %v, %v; want 1 item (limit passed through)", got, err)
	}
}
