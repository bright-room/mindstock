package barcode

import (
	"errors"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
)

func TestNewJAN(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		ok   bool
	}{
		{"valid", "4901234567894", true},
		{"check digit mismatch", "4901234567890", false},
		{"short valid", "49012347", true},
		{"short check digit mismatch", "49012340", false},
		{"12 digits", "490123456789", false},
		{"7 digits", "4901234", false},
		{"9 digits", "490123477", false},
		{"short non digits", "4901234A", false},
		{"non digits", "49012345678AB", false},
		{"leading space", " 4901234567894", false},
		{"empty", "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			j, err := NewJAN(tt.raw)
			if tt.ok {
				if err != nil || j.String() != tt.raw {
					t.Fatalf("got %q, %v", j.String(), err)
				}
				return
			}
			if !errors.Is(err, domain.ErrValidation) {
				t.Errorf("got %v", err)
			}
		})
	}
}

func TestBarcode(t *testing.T) {
	if b := Unlinked(); b.IsLinked() {
		t.Error("unlinked is linked")
	} else if _, ok := b.JAN(); ok {
		t.Error("unlinked has jan")
	}
	j, err := NewJAN("4901234567894")
	if err != nil {
		t.Fatal(err)
	}
	b := LinkedTo(j)
	got, ok := b.JAN()
	if !b.IsLinked() || !ok || got != j {
		t.Errorf("got %v, %v", got, ok)
	}
}
