package db_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/domain/stock"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func mustStockQty(t *testing.T, n int32) stock.Quantity {
	t.Helper()
	q, err := stock.NewQuantity(n)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func newProductID() product.ID { return product.ID(uuid.New()) }

func TestMovementRepository_AppendAndList(t *testing.T) {
	ctx := context.Background()
	repo := db.NewMovementRepository(dbtest.New(t))
	pid := newProductID()
	actor := resident.NewID()
	// JST の時刻で入れても同じ瞬間で読める。
	at := time.Date(2026, 11, 29, 9, 30, 0, 0, stock.JST)
	note, err := stock.NewNote("まとめ買い")
	if err != nil {
		t.Fatal(err)
	}

	rid, err := repo.Append(ctx, pid, stock.NewReplenishment(mustStockQty(t, 5), at, actor, note))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Append(ctx, pid, stock.NewConsumption(mustStockQty(t, 2), at.Add(time.Hour), actor, stock.Note{})); err != nil {
		t.Fatal(err)
	}
	reason, err := stock.NewReason("数え間違い")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Append(ctx, pid, stock.NewCorrection(rid, mustStockQty(t, 4), at.Add(2*time.Hour), actor, reason)); err != nil {
		t.Fatal(err)
	}

	ms, err := repo.ListByProduct(ctx, pid)
	if err != nil {
		t.Fatal(err)
	}
	list := ms.List()
	if len(list) != 3 {
		t.Fatalf("len = %d, want 3", len(list))
	}
	var prev int64
	for _, m := range list {
		id, ok := m.ID()
		if !ok || id.Int64() <= prev {
			t.Errorf("ID 昇順でない: %v", list)
		}
		prev = id.Int64()
	}
	if !list[0].Kind().IsReplenishment() || list[0].Note().String() != "まとめ買い" || list[0].Actor() != actor {
		t.Errorf("補充 = %+v", list[0])
	}
	if !list[0].OccurredAt().Equal(at) {
		t.Errorf("occurredAt = %v, want %v", list[0].OccurredAt(), at)
	}
	target, gotReason, ok := list[2].Correction()
	if !ok || target != rid || gotReason != reason {
		t.Errorf("Correction() = %v, %v, %v", target, gotReason, ok)
	}
	if _, _, ok := list[1].Correction(); ok {
		t.Error("消費は訂正ではない")
	}

	empty, err := repo.ListByProduct(ctx, newProductID())
	if err != nil || len(empty.List()) != 0 {
		t.Errorf("変動なし = %v, %v", empty, err)
	}
}

func TestMovementRepository_ListByProducts(t *testing.T) {
	ctx := context.Background()
	repo := db.NewMovementRepository(dbtest.New(t))
	p1, p2, none := newProductID(), newProductID(), newProductID()
	actor := resident.NewID()
	at := time.Now()
	for _, c := range []struct {
		pid product.ID
		n   int32
	}{{p1, 1}, {p2, 2}, {p1, 3}} {
		if _, err := repo.Append(ctx, c.pid, stock.NewReplenishment(mustStockQty(t, c.n), at, actor, stock.Note{})); err != nil {
			t.Fatal(err)
		}
	}

	got, err := repo.ListByProducts(ctx, []product.ID{p1, p2, none})
	if err != nil {
		t.Fatal(err)
	}
	if len(got[p1].List()) != 2 || len(got[p2].List()) != 1 {
		t.Errorf("商品ごとの件数 = %d, %d", len(got[p1].List()), len(got[p2].List()))
	}
	if got[p1].List()[0].Quantity().Int32() != 1 || got[p1].List()[1].Quantity().Int32() != 3 {
		t.Error("ID 昇順でない")
	}
	if _, err := repo.ListByProducts(ctx, nil); err != nil {
		t.Errorf("空入力: %v", err)
	}
}

func TestMovementRepository_ProductOf(t *testing.T) {
	ctx := context.Background()
	repo := db.NewMovementRepository(dbtest.New(t))
	pid := newProductID()
	id, err := repo.Append(ctx, pid, stock.NewReplenishment(mustStockQty(t, 1), time.Now(), resident.NewID(), stock.Note{}))
	if err != nil {
		t.Fatal(err)
	}
	got, err := repo.ProductOf(ctx, id)
	if err != nil || got != pid {
		t.Errorf("ProductOf = %v, %v, want %v", got, err, pid)
	}
	missing, _ := stock.NewMovementID(id.Int64() + 1000)
	if _, err := repo.ProductOf(ctx, missing); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("存在しない ID: %v", err)
	}
}
