// Package stock は在庫(入出庫の変動・正味数量・在庫状態・消費予測)のドメインモデル。
package stock

import (
	"fmt"
	"math"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

// Status は在庫の状態。
type Status string

const (
	StatusOut Status = "out"
	StatusLow Status = "low"
	StatusOK  Status = "ok"
)

func (s Status) String() string { return string(s) }

func (s Status) IsOut() bool { return s == StatusOut }
func (s Status) IsLow() bool { return s == StatusLow }
func (s Status) IsOK() bool  { return s == StatusOK }

// ForecastDays は在庫が尽きるまでの予測日数。
type ForecastDays struct {
	v int32
}

func (d ForecastDays) Int32() int32 { return d.v }

// Shortage は最低在庫に足りない数(買い物の目安)。0 以上。
type Shortage struct {
	v int32
}

func (s Shortage) Int32() int32 { return s.v }

// Stock は商品とその変動をまとめた在庫集約。更新メソッドは元の値を変えず、新しい Stock を返す。
// 返す Movement は追記すべき 1 件(未永続化)。
type Stock struct {
	Product   product.Product
	Movements Movements
}

func (s Stock) Quantity() NetQuantity {
	return s.Movements.NetQuantity()
}

// Status は数量 <= 0 で out、数量 <= 最低在庫で low、それ以外は ok。
func (s Stock) Status() Status {
	q := s.Quantity()
	switch {
	case !q.IsPositive():
		return StatusOut
	case q.Int32() <= s.Product.MinimumStock.Int32():
		return StatusLow
	}
	return StatusOK
}

// Shortage は最低在庫に足りない数を返す。足りていれば 0。
func (s Stock) Shortage() Shortage {
	gap := int64(s.Product.MinimumStock.Int32()) - int64(s.Quantity().Int32())
	return Shortage{v: int32(min(max(gap, 0), math.MaxInt32))}
}

// Forecast は在庫が尽きるまでの日数を返す。数量が正で消費ペースがあるときだけ ok が true になる。
func (s Stock) Forecast(asOf time.Time) (ForecastDays, bool) {
	q := s.Quantity()
	rate := s.Movements.ConsumptionRatePerDay(asOf)
	if !q.IsPositive() || rate <= 0 {
		return ForecastDays{}, false
	}
	// 消費ペースがごく小さいと int32 を超えるので、int32 の最大値で頭打ちにする。
	days := math.Min(math.Round(float64(q.Int32())/rate), math.MaxInt32)
	return ForecastDays{v: int32(days)}, true
}

func (s Stock) Replenish(q Quantity, at time.Time, actor resident.ID, note Note) (Stock, Movement, error) {
	if s.Product.Status.IsArchived() {
		return Stock{}, Movement{}, fmt.Errorf("%w: product is archived", domain.ErrConflict)
	}
	m := NewReplenishment(q, at, actor, note)
	next := s.append(m)
	if next.Quantity().ExceedsMax() {
		return Stock{}, Movement{}, fmt.Errorf("%w: quantity exceeds the upper limit", domain.ErrConflict)
	}
	return next, m, nil
}

func (s Stock) Consume(q Quantity, at time.Time, actor resident.ID, note Note) (Stock, Movement, error) {
	if s.Product.Status.IsArchived() {
		return Stock{}, Movement{}, fmt.Errorf("%w: product is archived", domain.ErrConflict)
	}
	if !s.Quantity().AtLeast(q) {
		return Stock{}, Movement{}, fmt.Errorf("%w: insufficient stock", domain.ErrConflict)
	}
	m := NewConsumption(q, at, actor, note)
	return s.append(m), m, nil
}

// Correct は補充か消費 target の数量を q に訂正する。アーカイブ済みでも行える。
func (s Stock) Correct(target MovementID, q Quantity, at time.Time, actor resident.ID, reason Reason) (Stock, Movement, error) {
	if !s.Movements.HasBase(target) {
		return Stock{}, Movement{}, fmt.Errorf("%w: movement", domain.ErrNotFound)
	}
	m := NewCorrection(target, q, at, actor, reason)
	next := s.append(m)
	if next.Quantity().Int32() < 0 {
		return Stock{}, Movement{}, fmt.Errorf("%w: correction makes quantity negative", domain.ErrConflict)
	}
	// 上限を超えていても、減らす訂正は通す(上限を設ける前の在庫を直せるように)。
	if next.Quantity().ExceedsMax() && next.Quantity().GreaterThan(s.Quantity()) {
		return Stock{}, Movement{}, fmt.Errorf("%w: quantity exceeds the upper limit", domain.ErrConflict)
	}
	return next, m, nil
}

// Archive は数量がちょうど 0 のときだけアーカイブできる。
func (s Stock) Archive() (Stock, error) {
	if !s.Quantity().IsZero() {
		return Stock{}, fmt.Errorf("%w: stock must be zero to archive", domain.ErrConflict)
	}
	s.Product = s.Product.Archive()
	return s, nil
}

func (s Stock) Unarchive() Stock {
	s.Product = s.Product.Unarchive()
	return s
}

func (s Stock) append(m Movement) Stock {
	s.Movements = s.Movements.Add(m)
	return s
}
