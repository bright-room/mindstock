package storage

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"hash/crc32"
	"testing"
)

// pngChunk は PNG のチャンク(長さ・種別・本体・CRC)を w に書く。
func pngChunk(w *bytes.Buffer, kind string, body []byte) {
	_ = binary.Write(w, binary.BigEndian, uint32(len(body)))
	w.WriteString(kind)
	w.Write(body)
	crc := crc32.NewIEEE()
	crc.Write([]byte(kind))
	crc.Write(body)
	_ = binary.Write(w, binary.BigEndian, crc.Sum32())
}

// zeroPNG は全画素が 0 の PNG を作る。画素の中身は圧縮でほぼ消えるので、寸法の大きさに対してファイルは小さい。
// colorType は PNG の color type(0 グレー・2 RGB・6 RGBA)、depth はビット深度。
func zeroPNG(t *testing.T, width, height int, depth, colorType byte, interlaced bool) []byte {
	t.Helper()
	channels := map[byte]int{0: 1, 2: 3, 6: 4}[colorType]
	bitsPerPixel := channels * int(depth)
	rowBytes := func(w int) int { return (w*bitsPerPixel + 7) / 8 }

	rawSize := 0
	if interlaced {
		// Adam7 の 7 つのパス(開始位置と間隔)。
		for _, p := range [][4]int{{0, 0, 8, 8}, {4, 0, 8, 8}, {0, 4, 4, 8}, {2, 0, 4, 4}, {0, 2, 2, 4}, {1, 0, 2, 2}, {0, 1, 1, 2}} {
			pw := (width - p[0] + p[2] - 1) / p[2]
			ph := (height - p[1] + p[3] - 1) / p[3]
			if pw > 0 && ph > 0 {
				rawSize += ph * (1 + rowBytes(pw))
			}
		}
	} else {
		rawSize = height * (1 + rowBytes(width))
	}

	var idat bytes.Buffer
	zw := zlib.NewWriter(&idat)
	zeros := make([]byte, 1<<20)
	for n := rawSize; n > 0; {
		c := min(n, len(zeros))
		if _, err := zw.Write(zeros[:c]); err != nil {
			t.Fatal(err)
		}
		n -= c
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}

	var out bytes.Buffer
	out.WriteString("\x89PNG\r\n\x1a\n")
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], uint32(width))
	binary.BigEndian.PutUint32(ihdr[4:], uint32(height))
	ihdr[8], ihdr[9] = depth, colorType
	if interlaced {
		ihdr[12] = 1
	}
	pngChunk(&out, "IHDR", ihdr)
	pngChunk(&out, "IDAT", idat.Bytes())
	pngChunk(&out, "IEND", nil)
	return out.Bytes()
}

// progressiveJPEG は DC の走査だけを持つプログレッシブ JPEG を作る。係数は全て 0 で、
// デコーダは画素数に比例した係数バッファを確保する。components は 3(YCbCr)か 4(CMYK)。
func progressiveJPEG(width, height, components int) []byte {
	var b bytes.Buffer
	seg := func(marker byte, body []byte) {
		b.Write([]byte{0xff, marker})
		_ = binary.Write(&b, binary.BigEndian, uint16(len(body)+2))
		b.Write(body)
	}
	b.Write([]byte{0xff, 0xd8})
	if components == 4 {
		seg(0xee, []byte{'A', 'd', 'o', 'b', 'e', 0, 100, 0, 0, 0, 0, 0}) // transform=0 で CMYK として扱われる
	}
	dqt := append([]byte{0}, bytes.Repeat([]byte{1}, 64)...)
	seg(0xdb, dqt)
	sof := []byte{8, byte(height >> 8), byte(height), byte(width >> 8), byte(width), byte(components)}
	for i := 1; i <= components; i++ {
		sof = append(sof, byte(i), 0x11, 0)
	}
	seg(0xc2, sof)
	// DC 用のハフマン表: 長さ 1 の符号が 1 つだけ(シンボル 0 = 差分 0)。
	dht := append([]byte{0x00, 1}, make([]byte, 15)...)
	dht = append(dht, 0)
	seg(0xc4, dht)
	sos := []byte{byte(components)}
	for i := 1; i <= components; i++ {
		sos = append(sos, byte(i), 0x00)
	}
	sos = append(sos, 0, 0, 0)
	seg(0xda, sos)
	mcus := ((width + 7) / 8) * ((height + 7) / 8)
	b.Write(make([]byte, (mcus*components+7)/8+1))
	b.Write([]byte{0xff, 0xd9})
	return b.Bytes()
}

// bitWriter は VP8L のビット列(下位ビットから詰める)を作る。
type bitWriter struct {
	buf  []byte
	nbit int
}

func (w *bitWriter) bits(v uint32, n int) {
	for i := 0; i < n; i++ {
		if w.nbit%8 == 0 {
			w.buf = append(w.buf, 0)
		}
		w.buf[len(w.buf)-1] |= byte(v>>i&1) << (w.nbit % 8)
		w.nbit++
	}
}

// code はハフマン符号(上位ビットから読まれる)を書く。
func (w *bitWriter) code(v uint32, n int) {
	for i := n - 1; i >= 0; i-- {
		w.bits(v>>i&1, 1)
	}
}

// vp8lTwoLengthTree は、符号長が a と b の 2 通りだけの完全な木(符号長の符号は 1 ビットずつ)を書く。
// 長さ a の記号が countA 個、残りが長さ b(alphabet 個の記号がある)。
func (w *bitWriter) vp8lTwoLengthTree(alphabet, countA int, a, b uint32) {
	order := [19]uint32{17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15}
	last := 0
	for i, s := range order {
		if s == a || s == b {
			last = i
		}
	}
	w.bits(0, 1)                // 単純符号ではない
	w.bits(uint32(last+1-4), 4) // 符号長の符号の個数 - 4
	for _, s := range order[:last+1] {
		if s == a || s == b {
			w.bits(1, 3)
		} else {
			w.bits(0, 3)
		}
	}
	w.bits(0, 1) // max_symbol を使わない
	for i := 0; i < alphabet; i++ {
		if i < countA {
			w.bits(0, 1) // a(小さい方の値が先頭の符号 0)
		} else {
			w.bits(1, 1)
		}
	}
}

// vp8lUniformTree は先頭 256 記号の符号長が全て 8 の木を書く(記号 s の符号は s の 8 ビット)。
func (w *bitWriter) vp8lUniformTree() {
	w.bits(0, 1)
	w.bits(12-4, 4) // 符号長 8 の位置(順序の 11 番目)まで
	for i := 0; i < 12; i++ {
		if i == 11 {
			w.bits(1, 3)
		} else {
			w.bits(0, 3)
		}
	}
	w.bits(1, 1) // max_symbol を使う
	w.bits(3, 3) // 8 ビットで指定
	w.bits(254, 8)
}

// vp8lManyGroupsWebP は(区画が 2600 以上になる寸法で)ハフマン木を上限(2600 組)まで持つ WebP(VP8L)を作る。
// 木の大きさは画素数と関係なく決まる。
func vp8lManyGroupsWebP(width, height int) []byte {
	const (
		groups    = 2600
		cacheBits = 11
	)
	var w bitWriter
	w.bits(0x2f, 8)
	w.bits(uint32(width-1), 14)
	w.bits(uint32(height-1), 14)
	w.bits(1, 1)
	w.bits(0, 3)
	w.bits(0, 1) // 変換なし
	w.bits(1, 1) // カラーキャッシュ
	w.bits(cacheBits, 4)
	w.bits(1, 1) // メタ接頭辞画像
	w.bits(2, 3) // 区画は 16x16

	tiles := ((width + 15) / 16) * ((height + 15) / 16)
	if tiles < groups {
		panic("too few tiles")
	}
	// メタ画像: 区画 t の組番号 t を red(上位)と green(下位)で表す。
	w.bits(0, 1) // カラーキャッシュなし
	for range 4 {
		w.vp8lUniformTree()
	}
	w.vp8lTwoLengthTree(40, 24, 5, 6)
	for t := 0; t < tiles; t++ {
		g := min(t, groups-1)
		w.code(uint32(g&255), 8) // green
		w.code(uint32(g>>8), 8)  // red
		w.code(0, 8)             // blue
		w.code(0, 8)             // alpha
	}

	// 2600 組のハフマン木。green はカラーキャッシュ付きで最大の記号数になる。
	for range groups {
		w.vp8lTwoLengthTree(280+1<<cacheBits, 1768, 11, 12)
		w.vp8lUniformTree() // red
		w.vp8lUniformTree() // blue
		w.vp8lUniformTree() // alpha
		w.vp8lTwoLengthTree(40, 24, 5, 6)
	}
	// 画素: 全て記号 0(green は 11 ビット、他は 8 ビット)。
	for range width * height {
		w.code(0, 11)
		w.code(0, 8)
		w.code(0, 8)
		w.code(0, 8)
	}
	return webpContainer(w.buf)
}

// vp8lPlainWebP は木が 1 組だけの WebP(VP8L)。全画素が同じ色で、ファイルは小さい。
func vp8lPlainWebP(width, height int) []byte {
	var w bitWriter
	w.bits(0x2f, 8)
	w.bits(uint32(width-1), 14)
	w.bits(uint32(height-1), 14)
	w.bits(1, 1)
	w.bits(0, 3)
	w.bits(0, 1) // 変換なし
	w.bits(0, 1) // カラーキャッシュなし
	w.bits(0, 1) // メタ接頭辞画像なし
	for range 4 {
		w.bits(1, 1) // 単純符号
		w.bits(0, 1) // 記号 1 つ
		w.bits(0, 1) // 1 ビットで指定
		w.bits(0, 1) // 記号 0
	}
	w.bits(1, 1) // 距離の木
	w.bits(0, 1)
	w.bits(0, 1)
	w.bits(0, 1)
	return webpContainer(w.buf)
}

func webpContainer(vp8l []byte) []byte {
	var b bytes.Buffer
	chunk := append([]byte{}, vp8l...)
	if len(chunk)%2 == 1 {
		chunk = append(chunk, 0)
	}
	b.WriteString("RIFF")
	_ = binary.Write(&b, binary.LittleEndian, uint32(4+8+len(chunk)))
	b.WriteString("WEBPVP8L")
	_ = binary.Write(&b, binary.LittleEndian, uint32(len(vp8l)))
	b.Write(chunk)
	return b.Bytes()
}
