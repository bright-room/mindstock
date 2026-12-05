package household

import (
	"errors"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
)

func TestFailedAttempts(t *testing.T) {
	if _, err := NewFailedAttempts(-1); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("negative err = %v, want ErrValidation", err)
	}
	below, err := NewFailedAttempts(MaxFailedAttempts - 1)
	if err != nil {
		t.Fatal(err)
	}
	if err := below.RequireAttemptsLeft(); err != nil {
		t.Errorf("below limit err = %v", err)
	}
	at, err := NewFailedAttempts(MaxFailedAttempts)
	if err != nil {
		t.Fatal(err)
	}
	if err := at.RequireAttemptsLeft(); !errors.Is(err, domain.ErrTooManyAttempts) {
		t.Errorf("at limit err = %v, want ErrTooManyAttempts", err)
	}
}
