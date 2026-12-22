// Package storage は商品画像の加工と S3 互換ストレージへの保存を担う。
package storage

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"io"

	// 受け付ける入力形式のデコーダ登録(JPEG は image/jpeg で登録済み)。
	_ "image/gif"
	_ "image/png"

	xdraw "golang.org/x/image/draw"
	// WebP の入力デコーダ登録。
	_ "golang.org/x/image/webp"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const (
	// MaxUploadBytes は受け付ける原画像の最大バイト数。
	MaxUploadBytes = 8 << 20
	// maxSourceEdge は原画像の 1 辺の上限(px)。
	maxSourceEdge = 4096
	// maxPixels は原画像の画素数の上限(2 Mi 画素。1920x1080 が収まる)。
	//
	// 画像処理 1 件のヒープは、MaxUploadBytes の分を含めて 192 MiB(Pod の上限 256 MiB の 3/4)に収める。
	// 展開後の大きさは、DecodeConfig では形式の違いが分からないもの(プログレッシブ JPEG の係数・
	// インターレース PNG のパスごとの画像・CMYK)で 1 画素あたり 10〜35 バイトほどになる。
	// これらは見分けず、常に最悪の形式として見積もってこの値にしている(実測は image_memory_test.go)。
	// WebP(VP8L)はハフマン木が画素数と関係なく 150 MiB ほどになりうるので、その分を除いた残りで収まる値にしてある。
	maxPixels   = 2 << 20
	maxEdge     = 512
	jpegQuality = 85
)

// decodeSlots は画像のデコードと縮小を同時に 1 件までにする。1 件でも 100 MiB を超えて使いうるので、
// 同時に何件も処理してメモリを使い切らないようにする(利用者は家族だけなので 1 件で足りる)。
var decodeSlots = make(chan struct{}, 1)

// process は原画像を最大辺 512px・品質 85 の JPEG に作り直し、その sha256(16 進)を保存キーとして返す。
// 透過部分は白で塗る。デコードできない入力と、辺(maxSourceEdge)か画素数(maxPixels)が上限を超える入力は、
// デコードの前に domain.ErrValidation で断る。
func process(raw io.Reader) (jpegBytes []byte, key string, err error) {
	data, err := io.ReadAll(io.LimitReader(raw, MaxUploadBytes+1))
	if err != nil {
		return nil, "", fmt.Errorf("read image: %w", err)
	}
	if len(data) > MaxUploadBytes {
		return nil, "", fmt.Errorf("%w: image exceeds %d bytes", domain.ErrValidation, MaxUploadBytes)
	}

	decodeSlots <- struct{}{}
	defer func() { <-decodeSlots }()

	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, "", fmt.Errorf("%w: unsupported or broken image", domain.ErrValidation)
	}
	// 辺を先に見るので、掛け算は桁あふれしない。
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > maxSourceEdge || cfg.Height > maxSourceEdge ||
		cfg.Width*cfg.Height > maxPixels {
		return nil, "", fmt.Errorf("%w: image dimensions out of range", domain.ErrValidation)
	}

	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", fmt.Errorf("%w: unsupported or broken image", domain.ErrValidation)
	}

	w, h := fit(cfg.Width, cfg.Height)
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(dst, dst.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	if w == cfg.Width && h == cfg.Height {
		draw.Draw(dst, dst.Bounds(), src, src.Bounds().Min, draw.Over)
	} else {
		xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), xdraw.Over, nil)
	}

	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: jpegQuality}); err != nil {
		return nil, "", fmt.Errorf("encode jpeg: %w", err)
	}
	sum := sha256.Sum256(buf.Bytes())
	return buf.Bytes(), hex.EncodeToString(sum[:]), nil
}

// fit は最大辺が maxEdge に収まるよう縦横比を保って縮めた寸法を返す。小さい画像はそのまま。
func fit(w, h int) (int, int) {
	long := max(w, h)
	if long <= maxEdge {
		return w, h
	}
	return max(1, w*maxEdge/long), max(1, h*maxEdge/long)
}
