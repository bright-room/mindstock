package product

import (
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const imageKeyLength = 64

// ImageKey は画像の保存キー。出力 JPEG の sha256(小文字 16 進 64 文字)。
type ImageKey struct {
	v string
}

func NewImageKey(raw string) (ImageKey, error) {
	if len(raw) != imageKeyLength {
		return ImageKey{}, fmt.Errorf("%w: image key must be %d lowercase hex characters", domain.ErrValidation, imageKeyLength)
	}
	for i := 0; i < len(raw); i++ {
		c := raw[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return ImageKey{}, fmt.Errorf("%w: image key must be %d lowercase hex characters", domain.ErrValidation, imageKeyLength)
		}
	}
	return ImageKey{v: raw}, nil
}

func (k ImageKey) String() string {
	return k.v
}

// Image は商品画像が保存済みかどうかを表す。
type Image struct {
	key    ImageKey
	stored bool
}

func NoImage() Image {
	return Image{}
}

func StoredAt(k ImageKey) Image {
	return Image{key: k, stored: true}
}

// Key は保存済みのときだけ ok が true になる。
func (i Image) Key() (ImageKey, bool) {
	return i.key, i.stored
}

// ImageURL は画像を取得するための URL(presigned GET など)。
type ImageURL struct {
	v string
}

func NewImageURL(raw string) (ImageURL, error) {
	if raw == "" {
		return ImageURL{}, fmt.Errorf("%w: image url must not be empty", domain.ErrValidation)
	}
	return ImageURL{v: raw}, nil
}

func (u ImageURL) String() string {
	return u.v
}
