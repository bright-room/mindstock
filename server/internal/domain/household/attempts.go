package household

import (
	"fmt"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const (
	// MaxFailedAttempts は AttemptWindow の間に許す、存在しない招待コードでの照会・参加の失敗回数。総当たりを防ぐ。
	MaxFailedAttempts = 10
	// AttemptWindow は失敗を数える期間。
	AttemptWindow = time.Hour
)

// AttemptWindowStart は now の時点で数える失敗の起点(これより後の失敗を数える)。
func AttemptWindowStart(now time.Time) time.Time {
	return now.Add(-AttemptWindow)
}

// FailedAttempts は居住者が直近 AttemptWindow の間に、存在しない招待コードで照会・参加に失敗した回数。
type FailedAttempts struct {
	n int
}

func NewFailedAttempts(n int) (FailedAttempts, error) {
	if n < 0 {
		return FailedAttempts{}, fmt.Errorf("%w: failed attempts must be 0 or more", domain.ErrValidation)
	}
	return FailedAttempts{n: n}, nil
}

// RequireAttemptsLeft は失敗が上限に達していれば domain.ErrTooManyAttempts を返す。
func (a FailedAttempts) RequireAttemptsLeft() error {
	if a.n >= MaxFailedAttempts {
		return fmt.Errorf("%w: invitation code", domain.ErrTooManyAttempts)
	}
	return nil
}
