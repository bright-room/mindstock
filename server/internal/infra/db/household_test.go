package db_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"gorm.io/gorm"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

func mustResident(t *testing.T, gdb *gorm.DB, subject, name string) resident.Resident {
	t.Helper()
	r := newResident(t, subject, name)
	if err := db.NewResidentRepository(gdb).Create(context.Background(), r); err != nil {
		t.Fatalf("create resident: %v", err)
	}
	return r
}

func mustName(t *testing.T, s string) household.Name {
	t.Helper()
	n, err := household.NewName(s)
	if err != nil {
		t.Fatalf("NewName: %v", err)
	}
	return n
}

func requireSameHousehold(t *testing.T, got, want household.Household) {
	t.Helper()
	if got.ID != want.ID || got.Name != want.Name {
		t.Fatalf("household = {%s %q}, want {%s %q}", got.ID, got.Name, want.ID, want.Name)
	}
	if len(got.Members) != len(want.Members) {
		t.Fatalf("members = %+v, want %+v", got.Members, want.Members)
	}
	for i := range want.Members {
		if got.Members[i] != want.Members[i] {
			t.Errorf("members[%d] = %+v, want %+v", i, got.Members[i], want.Members[i])
		}
	}
}

func TestHouseholdRepository_CreateAndFind(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewHouseholdRepository(gdb)
	owner := mustResident(t, gdb, "sub-owner", "たろう")
	want := household.Create(mustName(t, "山田家"), owner)
	if err := repo.Create(ctx, want); err != nil {
		t.Fatalf("Create: %v", err)
	}
	got, err := repo.FindByID(ctx, want.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	requireSameHousehold(t, got, want)
	if got.Owner().Resident.DisplayName.String() != "たろう" || !got.Owner().Role.IsOwner() {
		t.Errorf("owner = %+v", got.Owner())
	}
}

func TestHouseholdRepository_NotFound(t *testing.T) {
	ctx := context.Background()
	repo := db.NewHouseholdRepository(dbtest.New(t))
	if _, err := repo.FindByID(ctx, household.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("FindByID error = %v, want ErrNotFound", err)
	}
	if _, err := repo.FindByIDForUpdate(ctx, household.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("FindByIDForUpdate error = %v, want ErrNotFound", err)
	}
}

func TestHouseholdRepository_ListByMember(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewHouseholdRepository(gdb)
	a := mustResident(t, gdb, "sub-a", "A")
	b := mustResident(t, gdb, "sub-b", "B")
	x := household.Create(mustName(t, "X"), a)
	y := household.Create(mustName(t, "Y"), b).Join(a, household.RoleMember)
	z := household.Create(mustName(t, "Z"), b)
	for _, h := range []household.Household{x, y, z} {
		if err := repo.Create(ctx, h); err != nil {
			t.Fatalf("Create: %v", err)
		}
	}
	// Y は B がオーナーで A は後から参加。Create は全メンバーを保存する。
	got, err := repo.ListByMember(ctx, a.ID)
	if err != nil {
		t.Fatalf("ListByMember: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("got %d households, want 2", len(got))
	}
	requireSameHousehold(t, got[0], x)
	requireSameHousehold(t, got[1], y)

	c := mustResident(t, gdb, "sub-c", "C")
	none, err := repo.ListByMember(ctx, c.ID)
	if err != nil {
		t.Fatalf("ListByMember(none): %v", err)
	}
	if none == nil || len(none) != 0 {
		t.Errorf("none = %#v, want empty non-nil slice", none)
	}
}

func TestHouseholdRepository_OwnerFirstOnRestore(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewHouseholdRepository(gdb)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	m1 := mustResident(t, gdb, "sub-1", "一人目")
	m2 := mustResident(t, gdb, "sub-2", "二人目")
	h := household.Create(mustName(t, "家"), owner)
	if err := repo.Create(ctx, h); err != nil {
		t.Fatalf("Create: %v", err)
	}
	// オーナーより後に作られた行が先に参加した体で、参加順を保つ。
	h = h.Join(m1, household.RoleViewer).Join(m2, household.RoleMember)
	if err := repo.Save(ctx, h); err != nil {
		t.Fatalf("Save: %v", err)
	}
	got, err := repo.FindByID(ctx, h.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got.Owner().Resident.ID != owner.ID {
		t.Errorf("Owner = %+v, want %s first", got.Owner(), owner.ID)
	}
	requireSameHousehold(t, got, h)
}

func TestHouseholdRepository_OwnerFirstEvenIfRowsReordered(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewHouseholdRepository(gdb)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	m1 := mustResident(t, gdb, "sub-1", "一人目")
	h := household.Create(mustName(t, "家"), owner)
	if err := repo.Create(ctx, h); err != nil {
		t.Fatalf("Create: %v", err)
	}
	h = h.Join(m1, household.RoleMember)
	if err := repo.Save(ctx, h); err != nil {
		t.Fatalf("Save: %v", err)
	}
	// オーナー行の created_at をメンバーより後にしても、オーナーが先頭に来る。
	if err := gdb.Exec("UPDATE household_members SET created_at = now() + interval '1 hour' WHERE role = 'owner'").Error; err != nil {
		t.Fatalf("update: %v", err)
	}
	got, err := repo.FindByID(ctx, h.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if got.Owner().Resident.ID != owner.ID {
		t.Errorf("Owner = %+v, want %s first", got.Owner(), owner.ID)
	}
}

func TestHouseholdRepository_SaveMembers(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewHouseholdRepository(gdb)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	m1 := mustResident(t, gdb, "sub-1", "一人目")
	m2 := mustResident(t, gdb, "sub-2", "二人目")
	m3 := mustResident(t, gdb, "sub-3", "三人目")
	h := household.Create(mustName(t, "家"), owner).Join(m1, household.RoleMember).Join(m2, household.RoleMember)
	if err := repo.Create(ctx, h); err != nil {
		t.Fatalf("Create: %v", err)
	}

	// 改名・m1 の役割変更・m2 の除外・m3 の参加を一度に反映する。
	h, err := h.Rename(owner.ID, mustName(t, "新しい家"))
	if err != nil {
		t.Fatalf("Rename: %v", err)
	}
	if h, err = h.ChangeRole(owner.ID, m1.ID, household.RoleViewer); err != nil {
		t.Fatalf("ChangeRole: %v", err)
	}
	if h, err = h.RemoveMember(owner.ID, m2.ID); err != nil {
		t.Fatalf("RemoveMember: %v", err)
	}
	h = h.Join(m3, household.RoleMember)
	for range 2 { // 2 回目で行が増えないこと
		if err := repo.Save(ctx, h); err != nil {
			t.Fatalf("Save: %v", err)
		}
		got, err := repo.FindByID(ctx, h.ID)
		if err != nil {
			t.Fatalf("FindByID: %v", err)
		}
		requireSameHousehold(t, got, h)
	}
	var count int64
	if err := gdb.Table("household_members").Where("household_id = ?", h.ID.String()).Count(&count).Error; err != nil {
		t.Fatalf("count: %v", err)
	}
	if count != 3 {
		t.Errorf("member rows = %d, want 3", count)
	}
}

func TestHouseholdRepository_SaveNotFound(t *testing.T) {
	gdb := dbtest.New(t)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	h := household.Create(mustName(t, "家"), owner)
	if err := db.NewHouseholdRepository(gdb).Save(context.Background(), h); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("Save error = %v, want ErrNotFound", err)
	}
}

// tx1 が世帯行をロックしている間、tx2 の FindByIDForUpdate はブロックされ、
// tx1 のコミット後に tx1 の参加を含む状態を読む(ロックが無ければ即座に owner のみを読んで失敗する)。
func TestHouseholdRepository_ForUpdateSerializes(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	repo := db.NewHouseholdRepository(gdb)
	owner := mustResident(t, gdb, "sub-o", "オーナー")
	a := mustResident(t, gdb, "sub-a", "A")
	b := mustResident(t, gdb, "sub-b", "B")
	h := household.Create(mustName(t, "家"), owner)
	if err := repo.Create(ctx, h); err != nil {
		t.Fatalf("Create: %v", err)
	}

	tx := db.Tx{DB: gdb}
	locked := make(chan struct{})
	errs := make(chan error, 2)
	var seenByTx2 int
	go func() {
		errs <- tx.InTx(ctx, func(ctx context.Context) error {
			cur, err := repo.FindByIDForUpdate(ctx, h.ID)
			if err != nil {
				return err
			}
			close(locked)
			time.Sleep(300 * time.Millisecond) // tx2 がロック待ちに入る時間
			return repo.Save(ctx, cur.Join(a, household.RoleMember))
		})
	}()
	go func() {
		<-locked
		errs <- tx.InTx(ctx, func(ctx context.Context) error {
			cur, err := repo.FindByIDForUpdate(ctx, h.ID)
			if err != nil {
				return err
			}
			seenByTx2 = len(cur.Members)
			return repo.Save(ctx, cur.Join(b, household.RoleMember))
		})
	}()
	for range 2 {
		if err := <-errs; err != nil {
			t.Fatalf("tx: %v", err)
		}
	}
	if seenByTx2 != 2 {
		t.Errorf("tx2 saw %d members, want 2 (owner + tx1's joiner): lock did not serialize", seenByTx2)
	}
	got, err := repo.FindByID(ctx, h.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if len(got.Members) != 3 {
		t.Errorf("members = %+v, want owner + both joiners", got.Members)
	}
}
