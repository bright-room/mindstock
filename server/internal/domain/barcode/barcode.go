// Package barcode は商品のバーコード(JAN)を表す値オブジェクトを提供する。
package barcode

import (
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const (
	janLength      = 13 // 標準タイプ(EAN-13)
	shortJANLength = 8  // 短縮タイプ(EAN-8)
)

// JAN は JAN コード。13 桁の標準タイプか 8 桁の短縮タイプの数字で、チェックディジットが一致するもの。
// 短縮タイプは 13 桁に変換できないので、桁数のまま持つ。
type JAN struct {
	v string
}

// NewJAN は trim しない。前後に空白があれば不正。
func NewJAN(raw string) (JAN, error) {
	n := len(raw)
	if n != janLength && n != shortJANLength {
		return JAN{}, fmt.Errorf("%w: jan must be %d or %d digits", domain.ErrValidation, janLength, shortJANLength)
	}
	// チェックディジットの直前の桁から左へ、重みを 3・1 と交互にかけて足す(EAN-13・EAN-8 共通)
	sum := 0
	for i := 0; i < n; i++ {
		c := raw[i]
		if c < '0' || c > '9' {
			return JAN{}, fmt.Errorf("%w: jan must be digits", domain.ErrValidation)
		}
		if i == n-1 {
			break
		}
		d := int(c - '0')
		if (n-2-i)%2 == 0 {
			sum += d * 3
		} else {
			sum += d
		}
	}
	if (10-sum%10)%10 != int(raw[n-1]-'0') {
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
