package db_test

import (
	"context"
	"errors"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func issue(t *testing.T, h household.Household, actor household.Member, role household.Role) household.Invitation {
	t.Helper()
	inv, err := h.IssueInvitation(actor.Resident.ID, role)
	if err != nil {
		t.Fatalf("IssueInvitation: %v", err)
	}
	return inv
}

func TestInvitationRepository_DuplicateCodeKeepsTx(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewInvitationRepository(gdb)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	h := household.Create(mustName(t, "家"), owner)
	first := issue(t, h, h.Owner(), household.RoleMember)
	dup := first
	third := issue(t, h, h.Owner(), household.RoleViewer)

	err := db.Tx{DB: gdb}.InTx(ctx, func(ctx context.Context) error {
		if err := repo.Create(ctx, first); err != nil {
			return err
		}
		if err := repo.Create(ctx, dup); !errors.Is(err, domain.ErrConflict) {
			t.Errorf("duplicate Create error = %v, want ErrConflict", err)
		}
		return repo.Create(ctx, third)
	})
	if err != nil {
		t.Fatalf("tx: %v", err)
	}
	for _, want := range []household.Invitation{first, third} {
		got, err := repo.FindByCode(ctx, want.Code)
		if err != nil {
			t.Fatalf("FindByCode(%s): %v", want.Code, err)
		}
		if got != want {
			t.Errorf("FindByCode = %+v, want %+v", got, want)
		}
	}
}

func TestInvitationRepository_FindByCodeNotFound(t *testing.T) {
	repo := db.NewInvitationRepository(dbtest.New(t))
	if _, err := repo.FindByCode(context.Background(), household.GenerateCode()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
}

func TestInvitationRepository_ListUsable(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewInvitationRepository(gdb)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	h := household.Create(mustName(t, "家"), owner)
	invs := []household.Invitation{
		issue(t, h, h.Owner(), household.RoleMember),
		issue(t, h, h.Owner(), household.RoleViewer),
		issue(t, h, h.Owner(), household.RoleMember),
	}
	for _, inv := range invs {
		if err := repo.Create(ctx, inv); err != nil {
			t.Fatalf("Create: %v", err)
		}
	}
	revoked, err := h.RevokeInvitation(owner.ID, invs[1])
	if err != nil {
		t.Fatalf("RevokeInvitation: %v", err)
	}
	if err := repo.Save(ctx, revoked); err != nil {
		t.Fatalf("Save: %v", err)
	}
	// 失効は FindByCode にも反映される。
	if got, err := repo.FindByCode(ctx, revoked.Code); err != nil || !got.Revoked {
		t.Errorf("FindByCode = %+v, %v; want revoked", got, err)
	}
	got, err := repo.ListUsable(ctx, h.ID)
	if err != nil {
		t.Fatalf("ListUsable: %v", err)
	}
	if len(got) != 2 || got[0] != invs[0] || got[1] != invs[2] {
		t.Errorf("ListUsable = %+v, want [%+v %+v]", got, invs[0], invs[2])
	}
}

func TestInvitationRepository_SaveNotFound(t *testing.T) {
	repo := db.NewInvitationRepository(dbtest.New(t))
	inv := household.Invitation{Code: household.GenerateCode(), HouseholdID: household.NewID(), Role: household.RoleMember}
	if err := repo.Save(context.Background(), inv); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
}
