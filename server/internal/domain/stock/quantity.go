package stock

import (
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
)

// Quantity は補充・消費・訂正で扱う数量。1 以上。
type Quantity struct {
	v int32
}

func NewQuantity(n int32) (Quantity, error) {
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

// AtLeast は正味数量が q 以上かを返す。
func (n NetQuantity) AtLeast(q Quantity) bool {
	return n.v >= q.v
}
