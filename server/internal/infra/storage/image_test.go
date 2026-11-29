package storage

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
)

func solid(w, h int, c color.Color) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	return img
}

func encodePNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func decodeJPEG(t *testing.T, b []byte) image.Image {
	t.Helper()
	img, err := jpeg.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("output is not a JPEG: %v", err)
	}
	return img
}

func TestProcessShrinksLongEdge(t *testing.T) {
	out, _, err := process(bytes.NewReader(encodePNG(t, solid(1024, 512, color.RGBA{200, 50, 50, 255}))))
	if err != nil {
		t.Fatal(err)
	}
	b := decodeJPEG(t, out).Bounds()
	if b.Dx() != 512 || b.Dy() != 256 {
		t.Errorf("size = %dx%d, want 512x256", b.Dx(), b.Dy())
	}
}

func TestProcessKeepsSmall(t *testing.T) {
	out, _, err := process(bytes.NewReader(encodePNG(t, solid(300, 200, color.RGBA{0, 0, 255, 255}))))
	if err != nil {
		t.Fatal(err)
	}
	b := decodeJPEG(t, out).Bounds()
	if b.Dx() != 300 || b.Dy() != 200 {
		t.Errorf("size = %dx%d, want 300x200", b.Dx(), b.Dy())
	}
}

func TestProcessFlattensAlpha(t *testing.T) {
	out, _, err := process(bytes.NewReader(encodePNG(t, solid(64, 64, color.RGBA{0, 0, 0, 0}))))
	if err != nil {
		t.Fatal(err)
	}
	r, g, bl, _ := decodeJPEG(t, out).At(32, 32).RGBA()
	if r>>8 < 250 || g>>8 < 250 || bl>>8 < 250 {
		t.Errorf("pixel = (%d,%d,%d), want white", r>>8, g>>8, bl>>8)
	}
}

func TestProcessAcceptsFormats(t *testing.T) {
	img := solid(32, 32, color.RGBA{10, 200, 10, 255})
	var jpg, gifBuf bytes.Buffer
	if err := jpeg.Encode(&jpg, img, nil); err != nil {
		t.Fatal(err)
	}
	if err := gif.Encode(&gifBuf, img, nil); err != nil {
		t.Fatal(err)
	}
	inputs := map[string][]byte{"jpeg": jpg.Bytes(), "png": encodePNG(t, img), "gif": gifBuf.Bytes()}
	for name, in := range inputs {
		t.Run(name, func(t *testing.T) {
			out, _, err := process(bytes.NewReader(in))
			if err != nil {
				t.Fatal(err)
			}
			decodeJPEG(t, out)
		})
	}
}

func TestProcessRejects(t *testing.T) {
	tests := map[string][]byte{
		"empty":           {},
		"not an image":    []byte("not an image"),
		"too large":       padTo(encodePNG(t, solid(8, 8, color.RGBA{1, 2, 3, 255})), MaxUploadBytes+1),
		"too many pixels": encodePNG(t, image.NewGray(image.Rect(0, 0, 8000, 8000))),
	}
	for name, in := range tests {
		t.Run(name, func(t *testing.T) {
			_, _, err := process(bytes.NewReader(in))
			if !errors.Is(err, domain.ErrValidation) {
				t.Errorf("err = %v, want ErrValidation", err)
			}
		})
	}
}

// padTo は正しい画像の後ろにゴミを足して全体を n バイトにする(PNG デコーダは IEND 以降を無視する)。
func padTo(b []byte, n int) []byte {
	return append(b, bytes.Repeat([]byte{0}, n-len(b))...)
}

func TestProcessAcceptsExactlyMaxUploadBytes(t *testing.T) {
	in := padTo(encodePNG(t, solid(8, 8, color.RGBA{1, 2, 3, 255})), MaxUploadBytes)
	if _, _, err := process(bytes.NewReader(in)); err != nil {
		t.Errorf("err = %v, want nil at exactly MaxUploadBytes", err)
	}
}

func TestProcessKeyIsSha256(t *testing.T) {
	in := encodePNG(t, solid(100, 100, color.RGBA{1, 2, 3, 255}))
	out, key, err := process(bytes.NewReader(in))
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(out)
	if key != hex.EncodeToString(sum[:]) {
		t.Errorf("key = %s, want sha256 of output", key)
	}
	_, key2, err := process(bytes.NewReader(in))
	if err != nil {
		t.Fatal(err)
	}
	if key != key2 {
		t.Error("same input produced different keys")
	}
}
