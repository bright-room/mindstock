package db_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

// 上限まで記録すると数えた結果が上限に達し、期間を過ぎた記録は数えず、次の記録で消える。
func TestInvitationAttemptRepository(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewInvitationAttemptRepository(gdb)
	me := resident.NewID()
	other := resident.NewID()
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)

	for i := range household.MaxFailedAttempts - 1 {
		if err := repo.RecordFailure(ctx, me, now.Add(-time.Duration(i)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	// 期間外の古い失敗(この記録の時点では消えずに残り、数えるときに除かれる)
	if err := repo.RecordFailure(ctx, me, now.Add(-2*household.AttemptWindow)); err != nil {
		t.Fatal(err)
	}
	if err := repo.RecordFailure(ctx, other, now); err != nil {
		t.Fatal(err)
	}

	count := func(rid resident.ID) household.FailedAttempts {
		t.Helper()
		got, err := repo.CountFailuresSince(ctx, rid, household.AttemptWindowStart(now))
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if err := count(me).RequireAttemptsLeft(); err != nil {
		t.Errorf("below limit err = %v", err)
	}
	if err := repo.RecordFailure(ctx, me, now); err != nil {
		t.Fatal(err)
	}
	if err := count(me).RequireAttemptsLeft(); !errors.Is(err, domain.ErrTooManyAttempts) {
		t.Errorf("at limit err = %v, want ErrTooManyAttempts", err)
	}
	if err := count(other).RequireAttemptsLeft(); err != nil {
		t.Errorf("other resident err = %v", err)
	}

	var rows int64
	if err := gdb.Table("invitation_failures").Where("resident_id = ?", me.String()).Count(&rows).Error; err != nil {
		t.Fatal(err)
	}
	if rows != household.MaxFailedAttempts {
		t.Errorf("rows = %d, want %d (expired row pruned)", rows, household.MaxFailedAttempts)
	}
}
