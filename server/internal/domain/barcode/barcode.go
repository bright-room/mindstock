// Package barcode は商品のバーコード(JAN)を表す値オブジェクトを提供する。
package barcode

import (
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const janLength = 13

// JAN は EAN-13 の JAN コード。13 桁の数字でチェックディジットが一致するもの。
type JAN struct {
	v string
}

// NewJAN は trim しない。前後に空白があれば不正。
func NewJAN(raw string) (JAN, error) {
	if len(raw) != janLength {
		return JAN{}, fmt.Errorf("%w: jan must be %d digits", domain.ErrValidation, janLength)
	}
	sum := 0
	for i := 0; i < janLength; i++ {
		c := raw[i]
		if c < '0' || c > '9' {
			return JAN{}, fmt.Errorf("%w: jan must be %d digits", domain.ErrValidation, janLength)
		}
		if i == janLength-1 {
			break
		}
		d := int(c - '0')
		if i%2 == 0 {
			sum += d
		} else {
			sum += d * 3
		}
	}
	if (10-sum%10)%10 != int(raw[janLength-1]-'0') {
		return JAN{}, fmt.Errorf("%w: jan check digit mismatch", domain.ErrValidation)
	}
	return JAN{v: raw}, nil
}

func (j JAN) String() string {
	return j.v
}

// Barcode は商品に JAN が紐づいているかどうかを表す。
type Barcode struct {
	jan    JAN
	linked bool
}

func Unlinked() Barcode {
	return Barcode{}
}

func LinkedTo(j JAN) Barcode {
	return Barcode{jan: j, linked: true}
}

func (b Barcode) IsLinked() bool {
	return b.linked
}

// JAN は紐づいているときだけ ok が true になる。
func (b Barcode) JAN() (JAN, bool) {
	return b.jan, b.linked
}
