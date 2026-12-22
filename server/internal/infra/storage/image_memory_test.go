package storage

import (
	"bytes"
	"errors"
	"fmt"
	"runtime"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
)

// memoryBudget は画像処理 1 件が使ってよいヒープ(原画像の読み込み MaxUploadBytes を含む)。
// Pod の上限 256 MiB の 3/4 で、残りをランタイムと他の処理に残す。
const memoryBudget = 192 << 20

// peakHeap は f を動かす間のヒープ使用量の最大値(動かす前からの増分)を、短い間隔の標本から求める。
// GC を止めずに測るので、回収されていないごみも含む実際の使用量に近い。
func peakHeap(f func()) uint64 {
	runtime.GC()
	var base runtime.MemStats
	runtime.ReadMemStats(&base)

	stop, done := make(chan struct{}), make(chan uint64)
	go func() {
		var peak uint64
		var m runtime.MemStats
		for {
			runtime.ReadMemStats(&m)
			peak = max(peak, m.HeapAlloc)
			select {
			case <-stop:
				done <- peak
				return
			case <-time.After(200 * time.Microsecond):
			}
		}
	}()
	f()
	close(stop)
	return max(<-done, base.HeapAlloc) - base.HeapAlloc
}

func mib(n uint64) string { return fmt.Sprintf("%.1f MiB", float64(n)/(1<<20)) }

// 受け付ける上限の画像は、メモリの予算に収まる。上限は DecodeConfig で分かる寸法しか見ないので、
// 同じ寸法でいちばん重くなる形式(展開後に大きくなるもの)で確かめる。
func TestProcessWithinMemoryBudgetAtLimits(t *testing.T) {
	const square = 1448 // 1448 * 1448 が maxPixels 以下で最大の正方形
	if square*square > maxPixels || (square+1)*(square+1) <= maxPixels {
		t.Fatalf("square = %d is not the largest square within maxPixels", square)
	}
	tests := map[string][]byte{
		"極端に細長い(横・辺の上限ちょうど)16bit RGBA インターレース PNG": zeroPNG(t, maxSourceEdge, maxPixels/maxSourceEdge, 16, 6, true),
		"16bit RGBA インターレース PNG":                   zeroPNG(t, square, square, 16, 6, true),
		"画素数の上限ちょうど(8bit グレー PNG)":                 zeroPNG(t, 2048, maxPixels/2048, 8, 0, false),
		"プログレッシブ JPEG(YCbCr)":                      progressiveJPEG(square, square, 3),
		"プログレッシブ JPEG(CMYK)":                       progressiveJPEG(square, square, 4),
		"WebP VP8L":                                vp8lPlainWebP(square, square),
		"WebP VP8L(ハフマン木が上限(2600 組)まで)":            vp8lManyGroupsWebP(832, 800),
	}
	for name, in := range tests {
		t.Run(name, func(t *testing.T) {
			if len(in) > MaxUploadBytes {
				t.Fatalf("fixture is %d bytes, over MaxUploadBytes", len(in))
			}
			var err error
			peak := peakHeap(func() { _, _, err = process(bytes.NewReader(in)) })
			if err != nil {
				t.Fatalf("process: %v", err)
			}
			// 原画像がアップロードの上限いっぱいの大きさだったとして、読み込みの分を足す。
			worst := peak + uint64(MaxUploadBytes-len(in))
			t.Logf("peak heap = %s, with a maximum-size upload = %s", mib(peak), mib(worst))
			if worst > memoryBudget {
				t.Errorf("peak heap with a maximum-size upload = %s, over the budget %s", mib(worst), mib(memoryBudget))
			}
		})
	}
}

// 辺か画素数が上限を超える画像は、デコードの前に断る。デコードすると 1 GiB を超えるものを使い、
// 確保が起きていないことをヒープの増分で確かめる。
func TestProcessRejectsOversizedBeforeDecode(t *testing.T) {
	tests := map[string][]byte{
		"横が辺の上限を超える":               zeroPNG(t, maxSourceEdge+1, 1, 8, 0, false),
		"縦が辺の上限を超える":               zeroPNG(t, 1, maxSourceEdge+1, 8, 0, false),
		"画素数の上限を 1 行超える":           zeroPNG(t, 2048, maxPixels/2048+1, 8, 0, false),
		"極端に細長い 16bit RGBA PNG":    zeroPNG(t, 65536, 8, 16, 6, true),
		"プログレッシブ JPEG(辺の上限を超える)":   progressiveJPEG(maxSourceEdge+1, 16, 4),
		"プログレッシブ JPEG(画素数の上限を超える)": progressiveJPEG(4096, 4096, 4),
		"WebP VP8L(最大寸法)":          vp8lPlainWebP(16384, 16384),
	}
	for name, in := range tests {
		t.Run(name, func(t *testing.T) {
			var err error
			peak := peakHeap(func() { _, _, err = process(bytes.NewReader(in)) })
			if !errors.Is(err, domain.ErrValidation) {
				t.Errorf("err = %v, want ErrValidation", err)
			}
			if peak > 16<<20 {
				t.Errorf("peak heap = %s, want the image rejected before decoding", mib(peak))
			}
		})
	}
}
