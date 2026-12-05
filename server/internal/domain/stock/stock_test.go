package stock

import (
	"errors"
	"math"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/product"
)

func newProduct(t *testing.T, minimum int32) product.Product {
	t.Helper()
	name, err := product.NewName("牛乳")
	if err != nil {
		t.Fatal(err)
	}
	unit, err := product.NewUnit("本")
	if err != nil {
		t.Fatal(err)
	}
	m, err := product.NewMinimumStock(minimum)
	if err != nil {
		t.Fatal(err)
	}
	return product.AddCustom(household.NewID(), name, barcode.Unlinked(), unit, m)
}

func stockOf(t *testing.T, minimum int32, s *seq) Stock {
	t.Helper()
	return Stock{Product: newProduct(t, minimum), Movements: s.movements()}
}

func TestStatus(t *testing.T) {
	tests := []struct {
		qty, min int32
		want     Status
	}{
		{0, 0, StatusOut},
		{-1, 2, StatusOut},
		{2, 2, StatusLow},
		{1, 0, StatusOK},
		{3, 2, StatusOK},
	}
	for _, tt := range tests {
		s := newSeq(t)
		if tt.qty > 0 {
			s.rep(tt.qty, asOf)
		} else if tt.qty < 0 {
			s.con(-tt.qty, asOf)
		}
		got := stockOf(t, tt.min, s).Status()
		if got != tt.want {
			t.Errorf("(%d,%d) = %s, want %s", tt.qty, tt.min, got, tt.want)
		}
	}
	if !StatusOut.IsOut() || !StatusLow.IsLow() || !StatusOK.IsOK() || StatusOK.IsOut() {
		t.Error("predicates")
	}
}

func TestForecast(t *testing.T) {
	t.Run("数量 0 は不可", func(t *testing.T) {
		s := newSeq(t)
		s.rep(4, daysAgo(10))
		s.con(4, daysAgo(5))
		if _, ok := stockOf(t, 0, s).Forecast(asOf); ok {
			t.Error("ok should be false")
		}
	})
	t.Run("消費実績なしは不可", func(t *testing.T) {
		s := newSeq(t)
		s.rep(4, daysAgo(10))
		if _, ok := stockOf(t, 0, s).Forecast(asOf); ok {
			t.Error("ok should be false")
		}
	})
	t.Run("残 6・ペース 0.4 で 15 日", func(t *testing.T) {
		s := newSeq(t)
		s.rep(10, daysAgo(10))
		s.con(4, asOf)
		got, ok := stockOf(t, 0, s).Forecast(asOf)
		if !ok || got.Int32() != 15 {
			t.Errorf("got %d, %v", got.Int32(), ok)
		}
	})
	t.Run("消費ペースがごく小さいと int32 の最大値で頭打ち", func(t *testing.T) {
		s := newSeq(t)
		s.rep(MaxQuantity, asOf.AddDate(-5000, 0, 0))
		s.con(1, asOf.AddDate(-5000, 0, 0)) // 全期間 約 183 万日で 1 消費
		got, ok := stockOf(t, 0, s).Forecast(asOf)
		if !ok || got.Int32() != math.MaxInt32 {
			t.Errorf("got %d, %v", got.Int32(), ok)
		}
	})
	t.Run("2.5 日相当は 3 日", func(t *testing.T) {
		s := newSeq(t)
		s.rep(5, daysAgo(10))
		s.con(4, asOf) // 残 1、ペース 0.4 → 2.5
		got, ok := stockOf(t, 0, s).Forecast(asOf)
		if !ok || got.Int32() != 3 {
			t.Errorf("got %d, %v", got.Int32(), ok)
		}
	})
}

func TestShortage(t *testing.T) {
	tests := []struct {
		qty, min, want int32
	}{
		{1, 3, 2},
		{5, 3, 0},
		{3, 3, 0},
		{-1, 3, 4},
		{0, 0, 0},
	}
	for _, tt := range tests {
		s := newSeq(t)
		if tt.qty > 0 {
			s.rep(tt.qty, asOf)
		} else if tt.qty < 0 {
			s.con(-tt.qty, asOf)
		}
		if got := stockOf(t, tt.min, s).Shortage().Int32(); got != tt.want {
			t.Errorf("(%d,%d) = %d, want %d", tt.qty, tt.min, got, tt.want)
		}
	}
}

func TestReplenish(t *testing.T) {
	s := newSeq(t)
	s.rep(2, asOf)
	st := stockOf(t, 0, s)

	next, mv, err := st.Replenish(mustQty(t, 3), asOf, s.actor, Note{})
	if err != nil {
		t.Fatal(err)
	}
	if next.Quantity().Int32() != 5 {
		t.Errorf("quantity = %d", next.Quantity().Int32())
	}
	if !mv.Kind().IsReplenishment() {
		t.Error("kind")
	}
	if st.Quantity().Int32() != 2 {
		t.Error("original must not change")
	}

	archived := Stock{Product: st.Product.Archive(), Movements: st.Movements}
	if _, _, err := archived.Replenish(mustQty(t, 1), asOf, s.actor, Note{}); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("err = %v", err)
	}

	full := newSeq(t)
	full.rep(MaxQuantity-1, asOf)
	fst := stockOf(t, 0, full)
	if next, _, err := fst.Replenish(mustQty(t, 1), asOf, full.actor, Note{}); err != nil || next.Quantity().Int32() != MaxQuantity {
		t.Errorf("up to max: %d, %v", next.Quantity().Int32(), err)
	}
	if _, _, err := fst.Replenish(mustQty(t, 2), asOf, full.actor, Note{}); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("over max err = %v", err)
	}
}

func TestConsume(t *testing.T) {
	s := newSeq(t)
	s.rep(3, asOf)
	st := stockOf(t, 0, s)

	next, mv, err := st.Consume(mustQty(t, 3), asOf, s.actor, Note{})
	if err != nil {
		t.Fatal(err)
	}
	if next.Quantity().Int32() != 0 || !mv.Kind().IsConsumption() {
		t.Error("consume 3")
	}
	if _, _, err := st.Consume(mustQty(t, 4), asOf, s.actor, Note{}); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("over consume err = %v", err)
	}
	archived := Stock{Product: st.Product.Archive(), Movements: st.Movements}
	if _, _, err := archived.Consume(mustQty(t, 1), asOf, s.actor, Note{}); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("archived err = %v", err)
	}
}

func TestCorrect(t *testing.T) {
	reason := mustReason(t, "数え間違い")
	build := func() (*seq, int64, int64) {
		s := newSeq(t)
		r := s.rep(5, asOf)
		c := s.con(3, asOf)
		return s, r, c
	}

	t.Run("消費の訂正で数量が変わる", func(t *testing.T) {
		s, _, c := build()
		st := stockOf(t, 0, s)
		next, mv, err := st.Correct(mustMID(t, c), mustQty(t, 1), asOf, s.actor, reason)
		if err != nil {
			t.Fatal(err)
		}
		if next.Quantity().Int32() != 4 || !mv.Kind().IsCorrection() {
			t.Errorf("quantity = %d", next.Quantity().Int32())
		}
	})
	t.Run("訂正を対象にすると ErrNotFound", func(t *testing.T) {
		s, _, c := build()
		cor := s.cor(c, 1)
		st := stockOf(t, 0, s)
		if _, _, err := st.Correct(mustMID(t, cor), mustQty(t, 1), asOf, s.actor, reason); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("存在しない ID は ErrNotFound", func(t *testing.T) {
		s, _, _ := build()
		st := stockOf(t, 0, s)
		if _, _, err := st.Correct(mustMID(t, 99), mustQty(t, 1), asOf, s.actor, reason); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("負になる訂正は ErrConflict", func(t *testing.T) {
		s, r, _ := build()
		st := stockOf(t, 0, s)
		if _, _, err := st.Correct(mustMID(t, r), mustQty(t, 2), asOf, s.actor, reason); !errors.Is(err, domain.ErrConflict) {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("上限を超える訂正は ErrConflict", func(t *testing.T) {
		s := newSeq(t)
		r := s.rep(5, asOf)
		s.rep(MaxQuantity-5, asOf)
		st := stockOf(t, 0, s)
		if _, _, err := st.Correct(mustMID(t, r), mustQty(t, 6), asOf, s.actor, reason); !errors.Is(err, domain.ErrConflict) {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("上限を超えた在庫でも、減らす訂正は通る", func(t *testing.T) {
		s := newSeq(t)
		r := s.rep(MaxQuantity, asOf)
		s.rep(MaxQuantity, asOf) // 上限を設ける前の記録で、正味数量が上限を超えている
		st := stockOf(t, 0, s)
		next, _, err := st.Correct(mustMID(t, r), mustQty(t, 1), asOf, s.actor, reason)
		if err != nil || next.Quantity().Int32() != MaxQuantity+1 {
			t.Errorf("quantity = %d, err = %v", next.Quantity().Int32(), err)
		}
	})
	t.Run("アーカイブ済みでも成功", func(t *testing.T) {
		s, _, c := build()
		st := stockOf(t, 0, s)
		st.Product = st.Product.Archive()
		if _, _, err := st.Correct(mustMID(t, c), mustQty(t, 1), asOf, s.actor, reason); err != nil {
			t.Errorf("err = %v", err)
		}
	})
}

func TestArchive(t *testing.T) {
	zero := newSeq(t)
	zero.rep(2, asOf)
	zero.con(2, asOf)
	a, err := stockOf(t, 0, zero).Archive()
	if err != nil {
		t.Fatal(err)
	}
	if !a.Product.Status.IsArchived() {
		t.Error("should be archived")
	}
	if a.Unarchive().Product.Status.IsArchived() {
		t.Error("Unarchive should restore")
	}

	one := newSeq(t)
	one.rep(1, asOf)
	if _, err := stockOf(t, 0, one).Archive(); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("qty 1 err = %v", err)
	}
	neg := newSeq(t)
	neg.con(1, asOf)
	if _, err := stockOf(t, 0, neg).Archive(); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("qty -1 err = %v", err)
	}
}
