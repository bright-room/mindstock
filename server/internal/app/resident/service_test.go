package resident

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/bright-room/mindstock/server/internal/app"
	"github.com/bright-room/mindstock/server/internal/app/apptest"
	"github.com/bright-room/mindstock/server/internal/app/household/householdtest"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

// fakeRepo はテスト用のインメモリ Repository。
type fakeRepo struct {
	byID       map[dresident.ID]dresident.Resident
	findSubErr error // 設定時は FindBySubject がこのエラーを返す(DB 障害の模擬)
}

func newFakeRepo() *fakeRepo {
	return &fakeRepo{byID: map[dresident.ID]dresident.Resident{}}
}

func (f *fakeRepo) FindBySubject(_ context.Context, s dresident.AuthSubject) (dresident.Resident, error) {
	if f.findSubErr != nil {
		return dresident.Resident{}, f.findSubErr
	}
	for _, r := range f.byID {
		if r.Subject == s {
			return r, nil
		}
	}
	return dresident.Resident{}, fmt.Errorf("subject %s: %w", s, domain.ErrNotFound)
}

func (f *fakeRepo) FindByID(_ context.Context, id dresident.ID) (dresident.Resident, error) {
	r, ok := f.byID[id]
	if !ok {
		return dresident.Resident{}, fmt.Errorf("id %s: %w", id, domain.ErrNotFound)
	}
	return r, nil
}

func (f *fakeRepo) ListByIDs(_ context.Context, ids []dresident.ID) ([]dresident.Resident, error) {
	out := []dresident.Resident{}
	seen := map[dresident.ID]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		r, ok := f.byID[id]
		if !ok {
			return nil, fmt.Errorf("id %s: %w", id, domain.ErrNotFound)
		}
		out = append(out, r)
	}
	return out, nil
}

func (f *fakeRepo) Create(_ context.Context, r dresident.Resident) error {
	for _, existing := range f.byID {
		if existing.Subject == r.Subject {
			return fmt.Errorf("subject %s: %w", r.Subject, domain.ErrConflict)
		}
	}
	f.byID[r.ID] = r
	return nil
}

func (f *fakeRepo) Save(_ context.Context, r dresident.Resident) error {
	if _, ok := f.byID[r.ID]; !ok {
		return fmt.Errorf("id %s: %w", r.ID, domain.ErrNotFound)
	}
	f.byID[r.ID] = r
	return nil
}

// passTxRunner はトランザクションを張らず fn をそのまま実行する。
type passTxRunner struct{}

func (passTxRunner) InTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return fn(ctx)
}

func mustSubject(t *testing.T, raw string) dresident.AuthSubject {
	t.Helper()
	s, err := dresident.NewAuthSubject(raw)
	if err != nil {
		t.Fatalf("NewAuthSubject(%q): %v", raw, err)
	}
	return s
}

func mustName(t *testing.T, raw string) dresident.DisplayName {
	t.Helper()
	n, err := dresident.NewDisplayName(raw)
	if err != nil {
		t.Fatalf("NewDisplayName(%q): %v", raw, err)
	}
	return n
}

func TestRegister_New(t *testing.T) {
	repo := newFakeRepo()
	svc := NewService(repo, householdtest.NewHouseholds(), passTxRunner{}, &apptest.Recorder{})
	sub := mustSubject(t, "sub-1")
	name := mustName(t, "太郎")

	got, err := svc.Register(context.Background(), sub, name)
	if err != nil {
		t.Fatalf("Register: unexpected error: %v", err)
	}
	if got.Subject != sub || got.DisplayName != name {
		t.Errorf("Register returned %+v, want subject=%v name=%v", got, sub, name)
	}
	if len(repo.byID) != 1 {
		t.Fatalf("stored count = %d, want 1", len(repo.byID))
	}
	stored := repo.byID[got.ID]
	if stored.Subject != sub || stored.DisplayName != name {
		t.Errorf("stored = %+v, want subject=%v name=%v", stored, sub, name)
	}
}

func TestRegister_AlreadyRegistered(t *testing.T) {
	repo := newFakeRepo()
	svc := NewService(repo, householdtest.NewHouseholds(), passTxRunner{}, &apptest.Recorder{})
	sub := mustSubject(t, "sub-1")

	if _, err := svc.Register(context.Background(), sub, mustName(t, "太郎")); err != nil {
		t.Fatalf("first Register: %v", err)
	}
	_, err := svc.Register(context.Background(), sub, mustName(t, "次郎"))
	if !errors.Is(err, domain.ErrConflict) {
		t.Fatalf("second Register error = %v, want ErrConflict", err)
	}
	if len(repo.byID) != 1 {
		t.Errorf("stored count = %d, want 1", len(repo.byID))
	}
}

func TestRegister_LookupFailureIsNotTreatedAsUnregistered(t *testing.T) {
	repo := newFakeRepo()
	dbErr := errors.New("connection refused")
	repo.findSubErr = dbErr
	svc := NewService(repo, householdtest.NewHouseholds(), passTxRunner{}, &apptest.Recorder{})

	_, err := svc.Register(context.Background(), mustSubject(t, "sub-1"), mustName(t, "太郎"))
	if !errors.Is(err, dbErr) {
		t.Fatalf("Register error = %v, want the lookup error", err)
	}
	if errors.Is(err, domain.ErrNotFound) || errors.Is(err, domain.ErrConflict) {
		t.Errorf("Register error = %v, must not be classified as NotFound/Conflict", err)
	}
	if len(repo.byID) != 0 {
		t.Errorf("stored count = %d, want 0 (must not create on lookup failure)", len(repo.byID))
	}
}

func TestRename_NotFound(t *testing.T) {
	svc := NewService(newFakeRepo(), householdtest.NewHouseholds(), passTxRunner{}, &apptest.Recorder{})

	_, err := svc.Rename(context.Background(), dresident.NewID(), mustName(t, "太郎"))
	if !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("Rename error = %v, want ErrNotFound", err)
	}
}

func TestRename_OK(t *testing.T) {
	repo := newFakeRepo()
	svc := NewService(repo, householdtest.NewHouseholds(), passTxRunner{}, &apptest.Recorder{})
	ctx := context.Background()

	created, err := svc.Register(ctx, mustSubject(t, "sub-1"), mustName(t, "太郎"))
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	newName := mustName(t, "花子")

	got, err := svc.Rename(ctx, created.ID, newName)
	if err != nil {
		t.Fatalf("Rename: unexpected error: %v", err)
	}
	if got.DisplayName != newName {
		t.Errorf("Rename returned name %v, want %v", got.DisplayName, newName)
	}
	if stored := repo.byID[created.ID]; stored.DisplayName != newName {
		t.Errorf("stored name = %v, want %v", stored.DisplayName, newName)
	}
}

func TestRename_PublishesHouseholdChangedForEachHousehold(t *testing.T) {
	repo := newFakeRepo()
	hs := householdtest.NewHouseholds()
	rec := &apptest.Recorder{}
	svc := NewService(repo, hs, passTxRunner{}, rec)
	ctx := context.Background()

	taro, err := svc.Register(ctx, mustSubject(t, "sub-1"), mustName(t, "太郎"))
	if err != nil {
		t.Fatal(err)
	}
	other, err := svc.Register(ctx, mustSubject(t, "sub-2"), mustName(t, "次郎"))
	if err != nil {
		t.Fatal(err)
	}
	hname, err := dhousehold.NewName("我が家")
	if err != nil {
		t.Fatal(err)
	}
	h1, h2, h3 := dhousehold.Create(hname, taro), dhousehold.Create(hname, taro), dhousehold.Create(hname, other)
	for _, h := range []dhousehold.Household{h1, h2, h3} {
		if err := hs.Create(ctx, h); err != nil {
			t.Fatal(err)
		}
	}
	if got := rec.Events(); len(got) != 0 {
		t.Fatalf("events after Register = %v, want none", got)
	}

	if _, err := svc.Rename(ctx, taro.ID, mustName(t, "花子")); err != nil {
		t.Fatal(err)
	}
	got := rec.Events()
	if len(got) != 2 {
		t.Fatalf("events = %v, want 2", got)
	}
	ids := map[dhousehold.ID]bool{}
	for _, e := range got {
		ev, ok := e.(app.HouseholdChanged)
		if !ok {
			t.Fatalf("event = %T, want HouseholdChanged", e)
		}
		ids[ev.Household] = true
	}
	if !ids[h1.ID] || !ids[h2.ID] {
		t.Errorf("households = %v, want h1 and h2", ids)
	}
}

func TestRename_NotFoundPublishesNothing(t *testing.T) {
	rec := &apptest.Recorder{}
	svc := NewService(newFakeRepo(), householdtest.NewHouseholds(), passTxRunner{}, rec)
	if _, err := svc.Rename(context.Background(), dresident.NewID(), mustName(t, "太郎")); err == nil {
		t.Fatal("want error")
	}
	if got := rec.Events(); len(got) != 0 {
		t.Fatalf("events = %v, want none", got)
	}
}
