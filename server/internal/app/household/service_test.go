package household

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	"github.com/bright-room/mindstock/server/internal/app/apptest"
	"github.com/bright-room/mindstock/server/internal/app/household/householdtest"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

type passTxRunner struct{}

func (passTxRunner) InTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return fn(ctx)
}

type env struct {
	svc         *Service
	households  *householdtest.Households
	invitations *householdtest.Invitations
	attempts    *householdtest.Attempts
	rec         *apptest.Recorder
	now         *time.Time
}

func newEnv() env {
	hs, is, as := householdtest.NewHouseholds(), householdtest.NewInvitations(), householdtest.NewAttempts()
	rec := &apptest.Recorder{}
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	clock := &now
	svc := NewService(hs, is, as, passTxRunner{}, rec, func() time.Time { return *clock })
	return env{svc: svc, households: hs, invitations: is, attempts: as, rec: rec, now: clock}
}

func newResident(t *testing.T, sub string) dresident.Resident {
	t.Helper()
	s, err := dresident.NewAuthSubject(sub)
	if err != nil {
		t.Fatal(err)
	}
	n, err := dresident.NewDisplayName(sub)
	if err != nil {
		t.Fatal(err)
	}
	return dresident.Register(s, n)
}

func name(t *testing.T, raw string) dhousehold.Name {
	t.Helper()
	n, err := dhousehold.NewName(raw)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func (e env) create(t *testing.T, owner dresident.Resident) dhousehold.Household {
	t.Helper()
	h, err := e.svc.Create(context.Background(), owner, name(t, "我が家"))
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func (e env) issue(t *testing.T, owner dresident.Resident, h dhousehold.Household, role dhousehold.Role) dhousehold.Invitation {
	t.Helper()
	inv, err := e.svc.IssueInvitation(context.Background(), owner.ID, h.ID, role)
	if err != nil {
		t.Fatal(err)
	}
	return inv
}

func TestCreate_ListedForOwner(t *testing.T) {
	e := newEnv()
	owner, other := newResident(t, "owner"), newResident(t, "other")
	h := e.create(t, owner)

	got, err := e.svc.List(context.Background(), owner.ID)
	if err != nil || len(got) != 1 || got[0].ID != h.ID {
		t.Fatalf("owner list = %v, %v", got, err)
	}
	got, err = e.svc.List(context.Background(), other.ID)
	if err != nil || len(got) != 0 {
		t.Fatalf("other list = %v, %v", got, err)
	}
}

func TestRename_NonMemberNotFound_MemberForbidden(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member, stranger := newResident(t, "owner"), newResident(t, "member"), newResident(t, "stranger")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}

	if _, err := e.svc.Rename(ctx, stranger.ID, h.ID, name(t, "x")); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("non-member err = %v, want ErrNotFound", err)
	}
	if _, err := e.svc.Rename(ctx, member.ID, h.ID, name(t, "x")); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member err = %v, want ErrForbidden", err)
	}
	got, err := e.svc.Rename(ctx, owner.ID, h.ID, name(t, "新名"))
	if err != nil || got.Name.String() != "新名" {
		t.Errorf("owner rename = %v, %v", got, err)
	}
}

func TestRequireMember(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, stranger := newResident(t, "owner"), newResident(t, "stranger")
	h := e.create(t, owner)

	if err := e.svc.RequireMember(ctx, owner.ID, h.ID); err != nil {
		t.Errorf("member err = %v", err)
	}
	if err := e.svc.RequireMember(ctx, stranger.ID, h.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("non-member err = %v, want ErrNotFound", err)
	}
	if err := e.svc.RequireMember(ctx, owner.ID, dhousehold.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("missing household err = %v, want ErrNotFound", err)
	}
}

func TestLeave_OwnerConflict(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner := newResident(t, "owner")
	h := e.create(t, owner)

	if err := e.svc.Leave(ctx, owner.ID, h.ID); !errors.Is(err, domain.ErrConflict) {
		t.Fatalf("err = %v, want ErrConflict", err)
	}
	got, err := e.households.FindByID(ctx, h.ID)
	if err != nil || len(got.Members) != 1 {
		t.Errorf("members = %v, %v", got.Members, err)
	}
}

func TestIssueInvitation_RetriesOnCollision(t *testing.T) {
	e := newEnv()
	owner := newResident(t, "owner")
	h := e.create(t, owner)

	e.invitations.CollideNext(2)
	if _, err := e.svc.IssueInvitation(context.Background(), owner.ID, h.ID, dhousehold.RoleViewer); err != nil {
		t.Fatalf("2 collisions: %v", err)
	}
	if e.invitations.Len() != 1 {
		t.Errorf("stored = %d, want 1", e.invitations.Len())
	}

	e2 := newEnv()
	h2 := e2.create(t, owner)
	e2.invitations.CollideNext(3)
	_, err := e2.svc.IssueInvitation(context.Background(), owner.ID, h2.ID, dhousehold.RoleViewer)
	if err == nil || errors.Is(err, domain.ErrConflict) || errors.Is(err, domain.ErrNotFound) {
		t.Errorf("3 collisions err = %v, want internal error", err)
	}
	if e2.invitations.Len() != 0 {
		t.Errorf("stored = %d, want 0", e2.invitations.Len())
	}
}

func TestPreviewInvitation(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner := newResident(t, "owner")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleViewer)

	p, err := e.svc.PreviewInvitation(ctx, owner.ID, inv.Code)
	if err != nil || p.HouseholdName != h.Name || p.Role != dhousehold.RoleViewer {
		t.Fatalf("preview = %v, %v", p, err)
	}

	if err := e.svc.RevokeInvitation(ctx, owner.ID, h.ID, inv.Code); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.PreviewInvitation(ctx, owner.ID, inv.Code); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("revoked err = %v, want ErrConflict", err)
	}

	unknown, _ := dhousehold.NewCode("ZZZZZZ")
	if _, err := e.svc.PreviewInvitation(ctx, owner.ID, unknown); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unknown err = %v, want ErrNotFound", err)
	}
}

// 存在しないコードでの照会・参加は失敗として数え、上限に達したら照会も参加も断る。
// 断っている間は数えず、期間が過ぎれば再び使える。失効済み・成功は数えない。
func TestInvitationAttemptLimit(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner := newResident(t, "owner")
	guest := newResident(t, "guest")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	revoked := e.issue(t, owner, h, dhousehold.RoleViewer)
	if err := e.svc.RevokeInvitation(ctx, owner.ID, h.ID, revoked.Code); err != nil {
		t.Fatal(err)
	}
	unknown, _ := dhousehold.NewCode("ZZZZZZ")

	if _, err := e.svc.PreviewInvitation(ctx, guest.ID, inv.Code); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.PreviewInvitation(ctx, guest.ID, revoked.Code); !errors.Is(err, domain.ErrConflict) {
		t.Fatalf("revoked err = %v", err)
	}
	if got := e.attempts.Recorded(guest.ID); got != 0 {
		t.Fatalf("recorded = %d, want 0 (success and revoked are not failures)", got)
	}

	for i := range dhousehold.MaxFailedAttempts {
		var err error
		if i%2 == 0 {
			_, err = e.svc.PreviewInvitation(ctx, guest.ID, unknown)
		} else {
			_, err = e.svc.Join(ctx, guest, unknown)
		}
		if !errors.Is(err, domain.ErrNotFound) {
			t.Fatalf("attempt %d err = %v, want ErrNotFound", i, err)
		}
	}
	if _, err := e.svc.PreviewInvitation(ctx, guest.ID, inv.Code); !errors.Is(err, domain.ErrTooManyAttempts) {
		t.Errorf("preview err = %v, want ErrTooManyAttempts", err)
	}
	if _, err := e.svc.Join(ctx, guest, unknown); !errors.Is(err, domain.ErrTooManyAttempts) {
		t.Errorf("join err = %v, want ErrTooManyAttempts", err)
	}
	if got := e.attempts.Recorded(guest.ID); got != dhousehold.MaxFailedAttempts {
		t.Errorf("recorded = %d, want %d (blocked attempts are not recorded)", got, dhousehold.MaxFailedAttempts)
	}
	// 他の居住者には影響しない
	if _, err := e.svc.PreviewInvitation(ctx, owner.ID, inv.Code); err != nil {
		t.Errorf("other resident err = %v", err)
	}

	*e.now = e.now.Add(dhousehold.AttemptWindow)
	if _, err := e.svc.Join(ctx, guest, inv.Code); err != nil {
		t.Errorf("after window err = %v", err)
	}
}

func TestJoin(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, guest := newResident(t, "owner"), newResident(t, "guest")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleViewer)

	joined, err := e.svc.Join(ctx, guest, inv.Code)
	if err != nil {
		t.Fatal(err)
	}
	if role, err := joined.RoleOf(guest.ID); err != nil || role != dhousehold.RoleViewer {
		t.Errorf("role = %v, %v", role, err)
	}

	// 既存メンバー(オーナー自身)の再参加は役割を変えない。
	again, err := e.svc.Join(ctx, owner, inv.Code)
	if err != nil {
		t.Fatal(err)
	}
	if role, _ := again.RoleOf(owner.ID); !role.IsOwner() || len(again.Members) != 2 {
		t.Errorf("rejoin: role = %v, members = %d", role, len(again.Members))
	}

	// 失効済みはメンバーが増えない。
	late := newResident(t, "late")
	if err := e.svc.RevokeInvitation(ctx, owner.ID, h.ID, inv.Code); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.Join(ctx, late, inv.Code); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("revoked err = %v, want ErrConflict", err)
	}
	got, _ := e.households.FindByID(ctx, h.ID)
	if len(got.Members) != 2 {
		t.Errorf("members = %d, want 2", len(got.Members))
	}
}

func TestRevokeInvitation_OtherHousehold(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	ownerX, ownerY := newResident(t, "ownerx"), newResident(t, "ownery")
	hx, hy := e.create(t, ownerX), e.create(t, ownerY)
	invY := e.issue(t, ownerY, hy, dhousehold.RoleMember)

	if err := e.svc.RevokeInvitation(ctx, ownerX.ID, hx.ID, invY.Code); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
	if _, err := e.svc.PreviewInvitation(ctx, ownerX.ID, invY.Code); err != nil {
		t.Errorf("invitation of Y must stay usable: %v", err)
	}
}

func TestListInvitations_MemberForbidden(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member := newResident(t, "owner"), newResident(t, "member")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}

	if _, err := e.svc.ListInvitations(ctx, member.ID, h.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member err = %v, want ErrForbidden", err)
	}
	got, err := e.svc.ListInvitations(ctx, owner.ID, h.ID)
	if err != nil || len(got) != 1 {
		t.Errorf("owner list = %v, %v", got, err)
	}
}

// wantEvents は発行されたイベントが want と(順番も含めて)一致することを確かめ、記録を空に戻す。
func (e env) wantEvents(t *testing.T, want ...app.Event) {
	t.Helper()
	got := e.rec.Events()
	e.rec.Reset()
	if len(got) != len(want) {
		t.Fatalf("events = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("events = %v, want %v", got, want)
		}
	}
}

func TestCreate_PublishesNothing(t *testing.T) {
	e := newEnv()
	e.create(t, newResident(t, "owner"))
	e.wantEvents(t)
}

func TestRename_PublishesHouseholdChanged(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member := newResident(t, "owner"), newResident(t, "member")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID})
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID})

	if _, err := e.svc.Rename(ctx, member.ID, h.ID, name(t, "x")); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	e.wantEvents(t)
	if _, err := e.svc.Rename(ctx, owner.ID, h.ID, name(t, "新名")); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID})
}

func TestChangeRole_PublishesHouseholdChanged(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member := newResident(t, "owner"), newResident(t, "member")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID}, app.HouseholdChanged{Household: h.ID})
	if _, err := e.svc.ChangeRole(ctx, owner.ID, h.ID, member.ID, dhousehold.RoleViewer); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID})
}

func TestRevokeInvitation_PublishesHouseholdChanged(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner := newResident(t, "owner")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID})
	if err := e.svc.RevokeInvitation(ctx, owner.ID, h.ID, inv.Code); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID})
}

func TestRemoveMember_PublishesChangedThenRevoked(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member := newResident(t, "owner"), newResident(t, "member")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID}, app.HouseholdChanged{Household: h.ID})

	if _, err := e.svc.RemoveMember(ctx, member.ID, h.ID, owner.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	e.wantEvents(t)
	if _, err := e.svc.RemoveMember(ctx, owner.ID, h.ID, member.ID); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t,
		app.HouseholdChanged{Household: h.ID},
		app.MembershipRevoked{Household: h.ID, Resident: member.ID},
	)
}

// 外すときに失効させると、その世帯の有効な招待だけがすべて失効し、外した人は古いコードで再参加できない。
func TestRemoveMemberAndRevokeInvitations(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member, other := newResident(t, "owner"), newResident(t, "member"), newResident(t, "other")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}
	second := e.issue(t, owner, h, dhousehold.RoleViewer)
	otherH := e.create(t, other)
	otherInv := e.issue(t, other, otherH, dhousehold.RoleMember)

	if _, err := e.svc.RemoveMemberAndRevokeInvitations(ctx, member.ID, h.ID, owner.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("err = %v, want ErrForbidden", err)
	}
	if _, err := e.svc.PreviewInvitation(ctx, owner.ID, inv.Code); err != nil {
		t.Fatalf("invitation must stay usable after a failed removal: %v", err)
	}

	got, err := e.svc.RemoveMemberAndRevokeInvitations(ctx, owner.ID, h.ID, member.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Members) != 1 {
		t.Errorf("members = %d, want 1", len(got.Members))
	}
	for _, c := range []dhousehold.Code{inv.Code, second.Code} {
		if _, err := e.svc.Join(ctx, member, c); !errors.Is(err, domain.ErrConflict) {
			t.Errorf("join with %s err = %v, want ErrConflict", c, err)
		}
	}
	if _, err := e.svc.PreviewInvitation(ctx, other.ID, otherInv.Code); err != nil {
		t.Errorf("other household's invitation must stay usable: %v", err)
	}
}

// 失効させずに外すと、外した人は古いコードで再参加できる(これまでどおり)。
func TestRemoveMember_KeepsInvitations(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member := newResident(t, "owner"), newResident(t, "member")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.RemoveMember(ctx, owner.ID, h.ID, member.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Errorf("rejoin err = %v", err)
	}
}

func TestLeave_PublishesRevokedForActor(t *testing.T) {
	e := newEnv()
	ctx := context.Background()
	owner, member := newResident(t, "owner"), newResident(t, "member")
	h := e.create(t, owner)
	inv := e.issue(t, owner, h, dhousehold.RoleMember)
	if _, err := e.svc.Join(ctx, member, inv.Code); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t, app.HouseholdChanged{Household: h.ID}, app.HouseholdChanged{Household: h.ID})

	if err := e.svc.Leave(ctx, owner.ID, h.ID); !errors.Is(err, domain.ErrConflict) {
		t.Fatalf("err = %v, want ErrConflict", err)
	}
	e.wantEvents(t)
	if err := e.svc.Leave(ctx, member.ID, h.ID); err != nil {
		t.Fatal(err)
	}
	e.wantEvents(t,
		app.HouseholdChanged{Household: h.ID},
		app.MembershipRevoked{Household: h.ID, Resident: member.ID},
	)
}
