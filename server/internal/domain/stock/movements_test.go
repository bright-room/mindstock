package stock

import (
	"math"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

var asOf = time.Date(2026, 11, 29, 12, 0, 0, 0, JST)

// seq は ID を 1 から順に振った変動列を作る。
type seq struct {
	t     *testing.T
	actor resident.ID
	list  []Movement
}

func newSeq(t *testing.T) *seq {
	return &seq{t: t, actor: resident.NewID()}
}

func (s *seq) add(kind Kind, q int32, at time.Time, target int64, reason string) int64 {
	s.t.Helper()
	id := mustMID(s.t, int64(len(s.list)+1))
	var tgt MovementID
	var r Reason
	if target != 0 {
		tgt = mustMID(s.t, target)
		r = mustReason(s.t, reason)
	}
	m, err := RestoreMovement(id, kind, mustQty(s.t, q), at, s.actor, Note{}, tgt, r)
	if err != nil {
		s.t.Fatal(err)
	}
	s.list = append(s.list, m)
	return id.Int64()
}

func (s *seq) rep(q int32, at time.Time) int64 { return s.add(KindReplenishment, q, at, 0, "") }
func (s *seq) con(q int32, at time.Time) int64 { return s.add(KindConsumption, q, at, 0, "") }
func (s *seq) cor(target int64, q int32) int64 {
	return s.add(KindCorrection, q, asOf, target, "訂正")
}
func (s *seq) movements() Movements { return MovementsOf(s.list) }

func daysAgo(n int) time.Time { return asOf.AddDate(0, 0, -n) }

func TestNetQuantity_SaturatesInsteadOfOverflow(t *testing.T) {
	s := newSeq(t)
	for range 3000 {
		s.rep(MaxQuantity, asOf) // 合計 約 30 億で int32 を超える
	}
	if got := s.movements().NetQuantity().Int32(); got != math.MaxInt32 {
		t.Errorf("got %d, want MaxInt32", got)
	}
}

func TestNetQuantity(t *testing.T) {
	tests := []struct {
		name  string
		build func(s *seq)
		want  int32
	}{
		{"補充 5", func(s *seq) { s.rep(5, asOf) }, 5},
		{"補充 5・消費 2", func(s *seq) { s.rep(5, asOf); s.con(2, asOf) }, 3},
		{"消費 2 を 3 に訂正", func(s *seq) {
			s.rep(5, asOf)
			c := s.con(2, asOf)
			s.cor(c, 3)
		}, 2},
		{"同じ対象への訂正は ID が大きい方が効く", func(s *seq) {
			s.rep(5, asOf)
			c := s.con(2, asOf)
			s.cor(c, 3)
			s.cor(c, 1)
		}, 4},
		{"補充 5 を 1 に訂正・消費 2", func(s *seq) {
			r := s.rep(5, asOf)
			s.con(2, asOf)
			s.cor(r, 1)
		}, -1},
		{"空", func(s *seq) {}, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newSeq(t)
			tt.build(s)
			if got := s.movements().NetQuantity().Int32(); got != tt.want {
				t.Errorf("NetQuantity = %d, want %d", got, tt.want)
			}
		})
	}
}

func TestEntries(t *testing.T) {
	s := newSeq(t)
	s.rep(5, asOf)
	c := s.con(2, asOf)
	s.cor(c, 3)

	entries := s.movements().Entries()
	if len(entries) != 2 {
		t.Fatalf("len = %d, want 2", len(entries))
	}
	if !entries[0].Base().Kind().IsReplenishment() || !entries[1].Base().Kind().IsConsumption() {
		t.Error("追記順で補充・消費")
	}
	if _, _, ok := entries[0].Corrected(); ok {
		t.Error("補充は訂正されていない")
	}
	if entries[0].EffectiveQuantity().Int32() != 5 {
		t.Error("補充の実効数量は 5")
	}
	q, reason, ok := entries[1].Corrected()
	if !ok || q.Int32() != 3 || reason.String() != "訂正" {
		t.Errorf("Corrected() = %v, %v, %v", q, reason, ok)
	}
	if entries[1].EffectiveQuantity().Int32() != 3 {
		t.Error("実効数量は 3")
	}
}

func TestHasBase(t *testing.T) {
	s := newSeq(t)
	r := s.rep(5, asOf)
	c := s.con(2, asOf)
	cor := s.cor(c, 3)
	ms := s.movements()

	if !ms.HasBase(mustMID(t, r)) || !ms.HasBase(mustMID(t, c)) {
		t.Error("補充・消費の ID は true")
	}
	if ms.HasBase(mustMID(t, cor)) {
		t.Error("訂正の ID は false")
	}
	if ms.HasBase(mustMID(t, 99)) {
		t.Error("存在しない ID は false")
	}
}

func TestAdd(t *testing.T) {
	ms := MovementsOf(nil)
	next := ms.Add(NewReplenishment(mustQty(t, 4), asOf, resident.NewID(), Note{}))
	if len(ms.List()) != 0 || len(next.List()) != 1 {
		t.Error("Add は元を変更しない")
	}
	if next.NetQuantity().Int32() != 4 {
		t.Error("未永続化の変動も数える")
	}
}

func TestConsumptionRatePerDay(t *testing.T) {
	jstLate := time.Date(2026, 11, 27, 15, 30, 0, 0, time.UTC) // JST 11/28 0:30

	tests := []struct {
		name  string
		build func(s *seq)
		want  float64
	}{
		{"変動なし", func(s *seq) {}, 0},
		{"補充のみ", func(s *seq) { s.rep(10, daysAgo(10)) }, 0},
		{"10 日前に補充 10・5 日前に消費 4", func(s *seq) {
			s.rep(10, daysAgo(10))
			s.con(4, daysAgo(5))
		}, 0.4},
		{"同日", func(s *seq) {
			s.rep(10, asOf)
			s.con(4, asOf)
		}, 4},
		{"窓内の消費だけで 60 日", func(s *seq) {
			s.rep(30, daysAgo(100))
			s.con(10, daysAgo(90))
			s.con(6, daysAgo(10))
		}, 0.1},
		{"窓内が 0 なら全体平均", func(s *seq) {
			s.rep(30, daysAgo(100))
			s.con(10, daysAgo(90))
		}, 0.1},
		{"JST の日付で数える", func(s *seq) {
			s.rep(10, jstLate)
			s.con(4, jstLate)
		}, 4},
		{"訂正後の実効数量", func(s *seq) {
			s.rep(10, daysAgo(10))
			c := s.con(4, daysAgo(5))
			s.cor(c, 2)
		}, 0.2},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newSeq(t)
			tt.build(s)
			got := s.movements().ConsumptionRatePerDay(asOf)
			if math.Abs(got-tt.want) > 1e-9 {
				t.Errorf("rate = %v, want %v", got, tt.want)
			}
		})
	}
}
