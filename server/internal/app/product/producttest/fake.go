// Package producttest は商品ユースケースと HTTP のテストで共有するインメモリのフェイクを提供する。
package producttest

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
)

// Products は app/product.Repository のインメモリ実装。
type Products struct {
	mu    sync.Mutex
	order []dproduct.ID // 作成順
	byID  map[dproduct.ID]dproduct.Product
}

func NewProducts() *Products {
	return &Products{byID: map[dproduct.ID]dproduct.Product{}}
}

func (f *Products) FindByID(_ context.Context, id dproduct.ID) (dproduct.Product, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	p, ok := f.byID[id]
	if !ok {
		return dproduct.Product{}, fmt.Errorf("product %s: %w", id, domain.ErrNotFound)
	}
	return p, nil
}

func (f *Products) FindByIDForUpdate(ctx context.Context, id dproduct.ID) (dproduct.Product, error) {
	return f.FindByID(ctx, id)
}

func (f *Products) ListByHousehold(_ context.Context, hid dhousehold.ID, status dproduct.Status) ([]dproduct.Product, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := []dproduct.Product{}
	for _, id := range f.order {
		if p := f.byID[id]; p.HouseholdID == hid && p.Status == status {
			out = append(out, p)
		}
	}
	return out, nil
}

func (f *Products) Create(_ context.Context, p dproduct.Product) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := f.byID[p.ID]; ok {
		return fmt.Errorf("product %s: %w", p.ID, domain.ErrConflict)
	}
	if err := f.requireUniqueJAN(p); err != nil {
		return err
	}
	f.order = append(f.order, p.ID)
	f.byID[p.ID] = p
	return nil
}

func (f *Products) Save(_ context.Context, p dproduct.Product) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := f.byID[p.ID]; !ok {
		return fmt.Errorf("product %s: %w", p.ID, domain.ErrNotFound)
	}
	if err := f.requireUniqueJAN(p); err != nil {
		return err
	}
	f.byID[p.ID] = p
	return nil
}

// requireUniqueJAN は p 以外に同じ世帯・同じ JAN の商品があれば domain.ErrConflict を返す(DB の部分ユニークインデックスの代わり)。
func (f *Products) requireUniqueJAN(p dproduct.Product) error {
	jan, ok := p.Barcode.JAN()
	if !ok {
		return nil
	}
	for _, q := range f.byID {
		if qj, qok := q.Barcode.JAN(); qok && q.ID != p.ID && q.HouseholdID == p.HouseholdID && qj == jan {
			return fmt.Errorf("jan %s: %w", jan, domain.ErrConflict)
		}
	}
	return nil
}

// Images は app/product.ImageStorage のインメモリ実装。
// キーは原画像のバイト列の sha256。URL は https://images.test/<key>。
type Images struct {
	mu       sync.Mutex
	storeErr error
	calls    int
}

func NewImages() *Images {
	return &Images{}
}

// FailStoreWith は以降の Store を err で失敗させる。nil で解除する。
func (f *Images) FailStoreWith(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.storeErr = err
}

// StoreCalls は Store が呼ばれた回数(失敗した呼び出しを含む)。
func (f *Images) StoreCalls() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.calls
}

func (f *Images) Store(_ context.Context, raw io.Reader) (dproduct.ImageKey, error) {
	f.mu.Lock()
	f.calls++
	err := f.storeErr
	f.mu.Unlock()
	if err != nil {
		return dproduct.ImageKey{}, err
	}
	b, err := io.ReadAll(raw)
	if err != nil {
		return dproduct.ImageKey{}, err
	}
	sum := sha256.Sum256(b)
	return dproduct.NewImageKey(hex.EncodeToString(sum[:]))
}

func (f *Images) URL(_ context.Context, key dproduct.ImageKey) (dproduct.ImageURL, error) {
	return dproduct.NewImageURL("https://images.test/" + key.String())
}

// Catalog は app/catalog.Repository のインメモリ実装。
type Catalog struct {
	mu    sync.Mutex
	items []dcatalog.Item
}

func NewCatalog() *Catalog {
	return &Catalog{}
}

// Seed はカタログ商品を登録する。
func (f *Catalog) Seed(items ...dcatalog.Item) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.items = append(f.items, items...)
}

func (f *Catalog) Search(_ context.Context, q dcatalog.Query, limit dcatalog.SearchLimit) ([]dcatalog.Item, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	needle := strings.ToLower(q.String())
	out := []dcatalog.Item{}
	for _, it := range f.items {
		if strings.Contains(strings.ToLower(it.Name.String()), needle) {
			out = append(out, it)
		}
	}
	slices.SortFunc(out, func(a, b dcatalog.Item) int {
		if c := strings.Compare(a.Name.String(), b.Name.String()); c != 0 {
			return c
		}
		return strings.Compare(a.ID.String(), b.ID.String())
	})
	if len(out) > limit.Int() {
		out = out[:limit.Int()]
	}
	return out, nil
}

func (f *Catalog) FindByJAN(_ context.Context, j barcode.JAN) (dcatalog.Item, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, it := range f.items {
		if it.JAN == j {
			return it, nil
		}
	}
	return dcatalog.Item{}, fmt.Errorf("catalog jan %s: %w", j, domain.ErrNotFound)
}

func (f *Catalog) FindByID(_ context.Context, id dcatalog.ItemID) (dcatalog.Item, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, it := range f.items {
		if it.ID == id {
			return it, nil
		}
	}
	return dcatalog.Item{}, fmt.Errorf("catalog item %s: %w", id, domain.ErrNotFound)
}

func (f *Catalog) Create(_ context.Context, item dcatalog.Item) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, it := range f.items {
		if it.JAN == item.JAN {
			return fmt.Errorf("catalog item %s: %w", item.JAN, domain.ErrConflict)
		}
	}
	f.items = append(f.items, item)
	return nil
}
