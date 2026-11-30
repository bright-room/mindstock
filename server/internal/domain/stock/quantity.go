package stock

import (
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
)

// MaxQuantity は数量の上限。1 回の変動の数量と正味数量の両方に掛ける(int32 のあふれを防ぐ)。
const MaxQuantity int32 = 999_999

// Quantity は補充・消費・訂正で扱う数量。1 以上 MaxQuantity 以下。
type Quantity struct {
	v int32
}

func NewQuantity(n int32) (Quantity, error) {
	if n < 1 {
		return Quantity{}, fmt.Errorf("%w: quantity must be 1 or more", domain.ErrValidation)
	}
	if n > MaxQuantity {
		return Quantity{}, fmt.Errorf("%w: quantity must be %d or less", domain.ErrValidation, MaxQuantity)
	}
	return Quantity{v: n}, nil
}

// RestoreQuantity は保存済みの数量を戻す。上限を設ける前に記録された行も読めるよう、下限だけを確かめる。
func RestoreQuantity(n int32) (Quantity, error) {
	if n < 1 {
		return Quantity{}, fmt.Errorf("%w: quantity must be 1 or more", domain.ErrValidation)
	}
	return Quantity{v: n}, nil
}

func (q Quantity) Int32() int32 {
	return q.v
}

// NetQuantity は変動を畳み込んだ正味の在庫数。0 や負も取りうる。
type NetQuantity struct {
	v int32
}

func NetQuantityOf(n int32) NetQuantity {
	return NetQuantity{v: n}
}

func (n NetQuantity) Int32() int32 {
	return n.v
}

func (n NetQuantity) IsPositive() bool {
	return n.v > 0
}

func (n NetQuantity) IsZero() bool {
	return n.v == 0
}

// ExceedsMax は正味数量が上限 MaxQuantity を超えているかを返す。
func (n NetQuantity) ExceedsMax() bool {
	return n.v > MaxQuantity
}

// GreaterThan は正味数量が o より大きいかを返す。
func (n NetQuantity) GreaterThan(o NetQuantity) bool {
	return n.v > o.v
}

// AtLeast は正味数量が q 以上かを返す。
func (n NetQuantity) AtLeast(q Quantity) bool {
	return n.v >= q.v
}
