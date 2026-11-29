package db_test

import (
	"context"
	"errors"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func newResident(t *testing.T, subject, name string) resident.Resident {
	t.Helper()
	s, err := resident.NewAuthSubject(subject)
	if err != nil {
		t.Fatalf("NewAuthSubject: %v", err)
	}
	n, err := resident.NewDisplayName(name)
	if err != nil {
		t.Fatalf("NewDisplayName: %v", err)
	}
	return resident.Register(s, n)
}

func TestResidentRepository_CreateAndFind(t *testing.T) {
	ctx := context.Background()
	repo := db.NewResidentRepository(dbtest.New(t))
	want := newResident(t, "sub-1", "たろう")
	if err := repo.Create(ctx, want); err != nil {
		t.Fatalf("Create: %v", err)
	}
	bySubject, err := repo.FindBySubject(ctx, want.Subject)
	if err != nil {
		t.Fatalf("FindBySubject: %v", err)
	}
	if bySubject != want {
		t.Errorf("FindBySubject = %+v, want %+v", bySubject, want)
	}
	byID, err := repo.FindByID(ctx, want.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if byID != want {
		t.Errorf("FindByID = %+v, want %+v", byID, want)
	}
}

func TestResidentRepository_NotFound(t *testing.T) {
	ctx := context.Background()
	repo := db.NewResidentRepository(dbtest.New(t))
	s, _ := resident.NewAuthSubject("nobody")
	if _, err := repo.FindBySubject(ctx, s); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("FindBySubject error = %v, want ErrNotFound", err)
	}
	if _, err := repo.FindByID(ctx, resident.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("FindByID error = %v, want ErrNotFound", err)
	}
}

func TestResidentRepository_DuplicateSubject(t *testing.T) {
	ctx := context.Background()
	repo := db.NewResidentRepository(dbtest.New(t))
	if err := repo.Create(ctx, newResident(t, "sub-1", "たろう")); err != nil {
		t.Fatalf("first Create: %v", err)
	}
	err := repo.Create(ctx, newResident(t, "sub-1", "はなこ"))
	if !errors.Is(err, domain.ErrConflict) {
		t.Errorf("second Create error = %v, want ErrConflict", err)
	}
}

func TestResidentRepository_Save(t *testing.T) {
	ctx := context.Background()
	repo := db.NewResidentRepository(dbtest.New(t))
	r := newResident(t, "sub-1", "たろう")
	if err := repo.Create(ctx, r); err != nil {
		t.Fatalf("Create: %v", err)
	}
	newName, _ := resident.NewDisplayName("はなこ")
	if err := repo.Save(ctx, r.Rename(newName)); err != nil {
		t.Fatalf("Save: %v", err)
	}
	got, err := repo.FindByID(ctx, r.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got.DisplayName.String() != "はなこ" {
		t.Errorf("DisplayName = %q, want はなこ", got.DisplayName.String())
	}
}

func TestResidentRepository_SaveNotFound(t *testing.T) {
	repo := db.NewResidentRepository(dbtest.New(t))
	err := repo.Save(context.Background(), newResident(t, "sub-x", "だれか"))
	if !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("Save error = %v, want ErrNotFound", err)
	}
}

func TestTx_Rollback(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewResidentRepository(gdb)
	r := newResident(t, "sub-1", "たろう")
	boom := errors.New("boom")
	err := db.Tx{DB: gdb}.InTx(ctx, func(ctx context.Context) error {
		if err := repo.Create(ctx, r); err != nil {
			return err
		}
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("InTx error = %v, want boom", err)
	}
	if _, err := repo.FindByID(ctx, r.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("FindByID after rollback error = %v, want ErrNotFound", err)
	}
}

func TestTx_NestedJoinsOuter(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewResidentRepository(gdb)
	tx := db.Tx{DB: gdb}
	a := newResident(t, "sub-a", "あ")
	b := newResident(t, "sub-b", "い")
	boom := errors.New("boom")
	err := tx.InTx(ctx, func(ctx context.Context) error {
		if err := repo.Create(ctx, a); err != nil {
			return err
		}
		// 内側が成功しても、外側が失敗すれば内側の書き込みも巻き戻る(外側に参加している)
		if err := tx.InTx(ctx, func(ctx context.Context) error { return repo.Create(ctx, b) }); err != nil {
			return err
		}
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("InTx error = %v, want boom", err)
	}
	for _, r := range []resident.Resident{a, b} {
		if _, err := repo.FindBySubject(ctx, r.Subject); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("FindBySubject(%s) error = %v, want ErrNotFound", r.Subject.String(), err)
		}
	}
}

func TestTx_NestedCommitsOnce(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewResidentRepository(gdb)
	tx := db.Tx{DB: gdb}
	a := newResident(t, "sub-a", "あ")
	b := newResident(t, "sub-b", "い")
	err := tx.InTx(ctx, func(ctx context.Context) error {
		if err := repo.Create(ctx, a); err != nil {
			return err
		}
		return tx.InTx(ctx, func(ctx context.Context) error { return repo.Create(ctx, b) })
	})
	if err != nil {
		t.Fatalf("InTx: %v", err)
	}
	for _, r := range []resident.Resident{a, b} {
		if _, err := repo.FindBySubject(ctx, r.Subject); err != nil {
			t.Errorf("FindBySubject(%s): %v", r.Subject.String(), err)
		}
	}
}

func TestDBTest_TruncatesBetweenCalls(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	if err := db.NewResidentRepository(gdb).Create(ctx, newResident(t, "sub-1", "たろう")); err != nil {
		t.Fatalf("Create: %v", err)
	}
	gdb = dbtest.New(t)
	var n int64
	if err := gdb.Table("residents").Count(&n).Error; err != nil {
		t.Fatalf("count: %v", err)
	}
	if n != 0 {
		t.Errorf("residents count = %d, want 0", n)
	}
}

func TestResidentRepository_ListByIDs(t *testing.T) {
	ctx := context.Background()
	repo := db.NewResidentRepository(dbtest.New(t))
	a := newResident(t, "sub-a", "あ")
	b := newResident(t, "sub-b", "い")
	for _, r := range []resident.Resident{a, b} {
		if err := repo.Create(ctx, r); err != nil {
			t.Fatalf("Create: %v", err)
		}
	}

	got, err := repo.ListByIDs(ctx, []resident.ID{a.ID, b.ID})
	if err != nil || len(got) != 2 {
		t.Fatalf("ListByIDs = %v, %v, want 2 件", got, err)
	}
	got, err = repo.ListByIDs(ctx, []resident.ID{a.ID, a.ID})
	if err != nil || len(got) != 1 {
		t.Errorf("重複 ID は 1 件: %v, %v", got, err)
	}
	if _, err := repo.ListByIDs(ctx, []resident.ID{a.ID, resident.NewID()}); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("存在しない ID を含むと ErrNotFound: %v", err)
	}
	got, err = repo.ListByIDs(ctx, nil)
	if err != nil || len(got) != 0 {
		t.Errorf("空は空: %v, %v", got, err)
	}
}
