package stock

import (
	"errors"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

func TestNewInitialQuantity(t *testing.T) {
	at := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	actor := resident.NewID()

	if _, ok := NoInitialQuantity().Replenishment(at, actor); ok {
		t.Error("NoInitialQuantity: replenishment ok = true, want false")
	}

	zero, err := NewInitialQuantity(0)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := zero.Replenishment(at, actor); ok {
		t.Error("0: replenishment ok = true, want false")
	}

	five, err := NewInitialQuantity(5)
	if err != nil {
		t.Fatal(err)
	}
	m, ok := five.Replenishment(at, actor)
	if !ok {
		t.Fatal("5: replenishment ok = false, want true")
	}
	if !m.Kind().IsReplenishment() || m.Quantity().Int32() != 5 || !m.OccurredAt().Equal(at) || m.Actor() != actor || m.Note().String() != "" {
		t.Errorf("movement = %+v", m)
	}
	if _, has := m.ID(); has {
		t.Error("movement must not be persisted yet")
	}

	for _, n := range []int32{-1, MaxQuantity + 1} {
		if _, err := NewInitialQuantity(n); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("NewInitialQuantity(%d) err = %v, want ErrValidation", n, err)
		}
	}
	if _, err := NewInitialQuantity(MaxQuantity); err != nil {
		t.Errorf("NewInitialQuantity(max) err = %v", err)
	}
}
