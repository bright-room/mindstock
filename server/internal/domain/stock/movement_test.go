package stock

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

func mustQty(t *testing.T, n int32) Quantity {
	t.Helper()
	q, err := NewQuantity(n)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func mustMID(t *testing.T, n int64) MovementID {
	t.Helper()
	id, err := NewMovementID(n)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func mustReason(t *testing.T, raw string) Reason {
	t.Helper()
	r, err := NewReason(raw)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestNewQuantity(t *testing.T) {
	for _, n := range []int32{1, MaxQuantity} {
		if q, err := NewQuantity(n); err != nil || q.Int32() != n {
			t.Fatalf("NewQuantity(%d) = %v, %v", n, q, err)
		}
	}
	for _, n := range []int32{0, -1, MaxQuantity + 1} {
		if _, err := NewQuantity(n); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("NewQuantity(%d) err = %v, want ErrValidation", n, err)
		}
	}
}

func TestRestoreQuantity(t *testing.T) {
	// 上限を設ける前に記録された行も読める
	if q, err := RestoreQuantity(MaxQuantity + 1); err != nil || q.Int32() != MaxQuantity+1 {
		t.Fatalf("RestoreQuantity(over max) = %v, %v", q, err)
	}
	if _, err := RestoreQuantity(0); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("RestoreQuantity(0) err = %v, want ErrValidation", err)
	}
}

func TestNewMovementID(t *testing.T) {
	if _, err := NewMovementID(0); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("NewMovementID(0) err = %v", err)
	}
	id, err := ParseMovementID("42")
	if err != nil || id.Int64() != 42 {
		t.Fatalf("ParseMovementID(42) = %v, %v", id, err)
	}
	for _, s := range []string{"", "abc", "0", "-3"} {
		if _, err := ParseMovementID(s); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("ParseMovementID(%q) err = %v", s, err)
		}
	}
}

func TestParseKind(t *testing.T) {
	for _, s := range []string{"replenishment", "consumption", "correction"} {
		if k, err := ParseKind(s); err != nil || k.String() != s {
			t.Errorf("ParseKind(%q) = %v, %v", s, k, err)
		}
	}
	if _, err := ParseKind("x"); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("err = %v", err)
	}
	if !KindReplenishment.IsBase() || !KindConsumption.IsBase() || KindCorrection.IsBase() {
		t.Error("IsBase is wrong")
	}
}

func TestNewNote(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
		ok   bool
	}{
		{"空文字", "", "", true},
		{"空白のみ", "  \t ", "", true},
		{"255 文字の全角", strings.Repeat("あ", 255), strings.Repeat("あ", 255), true},
		{"256 文字", strings.Repeat("あ", 256), "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			n, err := NewNote(tt.raw)
			if tt.ok {
				if err != nil || n.String() != tt.want {
					t.Fatalf("got %q, %v", n.String(), err)
				}
				return
			}
			if !errors.Is(err, domain.ErrValidation) {
				t.Fatalf("err = %v", err)
			}
		})
	}
}

func TestNewReason(t *testing.T) {
	r, err := NewReason("  数え間違い ")
	if err != nil || r.String() != "数え間違い" {
		t.Fatalf("got %q, %v", r.String(), err)
	}
	for _, raw := range []string{"", "   ", strings.Repeat("あ", 256)} {
		if _, err := NewReason(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("NewReason(%q) err = %v", raw, err)
		}
	}
	if _, err := NewReason(strings.Repeat("あ", 255)); err != nil {
		t.Errorf("255 文字は受理: %v", err)
	}
}

func TestNetQuantity_Predicates(t *testing.T) {
	if !NetQuantityOf(1).IsPositive() || NetQuantityOf(0).IsPositive() || NetQuantityOf(-1).IsPositive() {
		t.Error("IsPositive")
	}
	if !NetQuantityOf(0).IsZero() || NetQuantityOf(1).IsZero() {
		t.Error("IsZero")
	}
	q := mustQty(t, 3)
	if !NetQuantityOf(3).AtLeast(q) || NetQuantityOf(2).AtLeast(q) {
		t.Error("AtLeast")
	}
	if !NetQuantityOf(MaxQuantity + 1).ExceedsMax() || NetQuantityOf(MaxQuantity).ExceedsMax() {
		t.Error("ExceedsMax")
	}
	if !NetQuantityOf(3).GreaterThan(NetQuantityOf(2)) || NetQuantityOf(2).GreaterThan(NetQuantityOf(2)) {
		t.Error("GreaterThan")
	}
}

func TestRestoreMovement(t *testing.T) {
	actor := resident.NewID()
	at := time.Date(2026, 11, 29, 0, 0, 0, 0, JST)
	q := mustQty(t, 2)
	id := mustMID(t, 5)
	target := mustMID(t, 3)
	reason := mustReason(t, "数え間違い")

	t.Run("訂正で reason がゼロ値", func(t *testing.T) {
		if _, err := RestoreMovement(id, KindCorrection, q, at, actor, Note{}, target, Reason{}); err == nil {
			t.Error("error を期待")
		}
	})
	t.Run("訂正で target がゼロ値", func(t *testing.T) {
		if _, err := RestoreMovement(id, KindCorrection, q, at, actor, Note{}, MovementID{}, reason); err == nil {
			t.Error("error を期待")
		}
	})
	t.Run("消費で target あり", func(t *testing.T) {
		if _, err := RestoreMovement(id, KindConsumption, q, at, actor, Note{}, target, Reason{}); err == nil {
			t.Error("error を期待")
		}
	})
	t.Run("正しい訂正", func(t *testing.T) {
		m, err := RestoreMovement(id, KindCorrection, q, at, actor, Note{}, target, reason)
		if err != nil {
			t.Fatal(err)
		}
		gotTarget, gotReason, ok := m.Correction()
		if !ok || gotTarget != target || gotReason != reason {
			t.Errorf("Correction() = %v, %v, %v", gotTarget, gotReason, ok)
		}
		if got, ok := m.ID(); !ok || got != id {
			t.Errorf("ID() = %v, %v", got, ok)
		}
	})
	t.Run("補充は reason を無視し訂正ではない", func(t *testing.T) {
		m, err := RestoreMovement(id, KindReplenishment, q, at, actor, Note{}, MovementID{}, reason)
		if err != nil {
			t.Fatal(err)
		}
		if _, _, ok := m.Correction(); ok {
			t.Error("補充は Correction() が ok=false")
		}
	})
}

func TestNewMovement_Unpersisted(t *testing.T) {
	m := NewReplenishment(mustQty(t, 1), time.Now(), resident.NewID(), Note{})
	if _, ok := m.ID(); ok {
		t.Error("未永続化は ID() の ok が false")
	}
	if !m.Kind().IsReplenishment() {
		t.Error("kind")
	}
}
