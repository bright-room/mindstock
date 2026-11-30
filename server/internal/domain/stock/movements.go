package stock

import (
	"math"
	"time"
)

// ForecastWindowDays は消費ペースを測る直近の日数。
const ForecastWindowDays = 60

// JST は日付の区切りに使うタイムゾーン。distroless に tzdata が無いので LoadLocation は使わない。
var JST = time.FixedZone("JST", 9*60*60)

// Entry は補充・消費 1 件と、それに対する最新の訂正をまとめた履歴の行。
type Entry struct {
	base      Movement
	corrected Quantity
	reason    Reason
	isCorr    bool
}

func (e Entry) Base() Movement { return e.base }

// Corrected は最新の訂正があるときだけ、訂正後の数量と理由を返し ok が true になる。
func (e Entry) Corrected() (Quantity, Reason, bool) {
	return e.corrected, e.reason, e.isCorr
}

// EffectiveQuantity は訂正があれば訂正後、無ければ元の数量。
func (e Entry) EffectiveQuantity() Quantity {
	if e.isCorr {
		return e.corrected
	}
	return e.base.quantity
}

// Movements は商品の変動を追記順(ID 昇順)に持つ。
type Movements struct {
	list []Movement
}

func MovementsOf(list []Movement) Movements {
	return Movements{list: append([]Movement(nil), list...)}
}

func (ms Movements) Add(m Movement) Movements {
	next := make([]Movement, 0, len(ms.list)+1)
	next = append(next, ms.list...)
	return Movements{list: append(next, m)}
}

func (ms Movements) List() []Movement {
	return append([]Movement(nil), ms.list...)
}

// HasBase は id が補充か消費の変動かを返す。
func (ms Movements) HasBase(id MovementID) bool {
	for _, m := range ms.list {
		if got, ok := m.ID(); ok && got == id && m.kind.IsBase() {
			return true
		}
	}
	return false
}

// Entries は補充・消費を追記順に 1 行ずつ返す。訂正は対象の行に畳み込む。
// 同じ対象への訂正は追記順で後のもの(ID が最大)が効く。
func (ms Movements) Entries() []Entry {
	entries := make([]Entry, 0, len(ms.list))
	index := map[MovementID]int{}
	for _, m := range ms.list {
		if !m.kind.IsBase() {
			continue
		}
		if id, ok := m.ID(); ok {
			index[id] = len(entries)
		}
		entries = append(entries, Entry{base: m})
	}
	for _, m := range ms.list {
		target, reason, ok := m.Correction()
		if !ok {
			continue
		}
		i, found := index[target]
		if !found {
			continue
		}
		entries[i].corrected = m.quantity
		entries[i].reason = reason
		entries[i].isCorr = true
	}
	return entries
}

// NetQuantity は補充を足し消費を引いた正味数量。訂正後の実効数量で数える。
// 途中の和があふれないよう int64 で数え、結果を int32 の範囲に丸める(上限は Replenish / Correct が守る)。
func (ms Movements) NetQuantity() NetQuantity {
	var sum int64
	for _, e := range ms.Entries() {
		q := int64(e.EffectiveQuantity().Int32())
		if e.base.kind.IsReplenishment() {
			sum += q
		} else {
			sum -= q
		}
	}
	return NetQuantityOf(int32(max(min(sum, math.MaxInt32), math.MinInt32)))
}

// ConsumptionRatePerDay は 1 日あたりの消費量。消費が無ければ 0。
// 直近 ForecastWindowDays 日に消費があればその窓で、無ければ最初の変動からの全期間で平均する。
// 日付は JST で数える。観測日数は最低 1 日。
func (ms Movements) ConsumptionRatePerDay(asOf time.Time) float64 {
	entries := ms.Entries()
	if len(entries) == 0 {
		return 0
	}
	today := dateOf(asOf)
	windowStart := today.AddDate(0, 0, -ForecastWindowDays)

	first := dateOf(entries[0].base.occurredAt)
	var total, inWindow int64
	for _, e := range entries {
		d := dateOf(e.base.occurredAt)
		if d.Before(first) {
			first = d
		}
		if !e.base.kind.IsConsumption() {
			continue
		}
		q := int64(e.EffectiveQuantity().Int32())
		total += q
		if !d.Before(windowStart) {
			inWindow += q
		}
	}
	if total == 0 {
		return 0
	}

	sinceFirst := max(daysBetween(first, today), 1)
	if inWindow > 0 {
		return float64(inWindow) / float64(min(sinceFirst, ForecastWindowDays))
	}
	return float64(total) / float64(sinceFirst)
}

// dateOf は t の JST 上の年月日を UTC 0 時の時刻にして返す。
func dateOf(t time.Time) time.Time {
	y, m, d := t.In(JST).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func daysBetween(from, to time.Time) int {
	return int(to.Sub(from) / (24 * time.Hour))
}
