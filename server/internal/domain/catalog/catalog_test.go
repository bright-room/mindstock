package catalog

import (
	"errors"
	"strings"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
)

func TestParseItemID(t *testing.T) {
	id := NewItemID()
	got, err := ParseItemID(id.String())
	if err != nil || got != id {
		t.Errorf("roundtrip: %v", err)
	}
	if _, err := ParseItemID("x"); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("got %v", err)
	}
}

func TestNewItemName(t *testing.T) {
	n, err := NewItemName("  牛乳  ")
	if err != nil || n.String() != "牛乳" {
		t.Fatalf("got %q, %v", n.String(), err)
	}
	if _, err := NewItemName(strings.Repeat("あ", 150)); err != nil {
		t.Errorf("150 chars: %v", err)
	}
	for _, raw := range []string{strings.Repeat("a", 151), "　 ", ""} {
		if _, err := NewItemName(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", raw, err)
		}
	}
}

func TestNewQuery(t *testing.T) {
	q, err := NewQuery("  100%  ")
	if err != nil || q.String() != "100%" {
		t.Fatalf("got %q, %v", q.String(), err)
	}
	if _, err := NewQuery(strings.Repeat("あ", 60)); err != nil {
		t.Errorf("60 chars: %v", err)
	}
	for _, raw := range []string{strings.Repeat("a", 61), "　 ", ""} {
		if _, err := NewQuery(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", raw, err)
		}
	}
}

func TestNewSearchLimit(t *testing.T) {
	for _, n := range []int{1, 100} {
		l, err := NewSearchLimit(n)
		if err != nil || l.Int() != n {
			t.Errorf("%d: %v", n, err)
		}
	}
	for _, n := range []int{0, 101, -1} {
		if _, err := NewSearchLimit(n); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%d: got %v", n, err)
		}
	}
	if DefaultSearchLimit().Int() != 20 {
		t.Error("default must be 20")
	}
}
