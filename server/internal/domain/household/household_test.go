package household

import (
	"errors"
	"strings"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

func newResident(t *testing.T, sub, name string) resident.Resident {
	t.Helper()
	s, err := resident.NewAuthSubject(sub)
	if err != nil {
		t.Fatal(err)
	}
	n, err := resident.NewDisplayName(name)
	if err != nil {
		t.Fatal(err)
	}
	return resident.Register(s, n)
}

func mustName(t *testing.T, raw string) Name {
	t.Helper()
	n, err := NewName(raw)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

// owner, member, viewer の 3 人が揃った世帯を作る。
func fixture(t *testing.T) (h Household, owner, member, viewer resident.Resident) {
	t.Helper()
	owner = newResident(t, "o", "オーナー")
	member = newResident(t, "m", "メンバー")
	viewer = newResident(t, "v", "閲覧者")
	h = Create(mustName(t, "わが家"), owner)
	h = h.Join(member, RoleMember)
	h = h.Join(viewer, RoleViewer)
	return
}

func TestNewName(t *testing.T) {
	n, err := NewName("  わが家  ")
	if err != nil || n.String() != "わが家" {
		t.Fatalf("got %q, %v", n.String(), err)
	}
	if _, err := NewName(strings.Repeat("あ", 30)); err != nil {
		t.Errorf("30 chars: %v", err)
	}
	for _, raw := range []string{strings.Repeat("あ", 31), "　", ""} {
		if _, err := NewName(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", raw, err)
		}
	}
}

func TestParseGrantableRole(t *testing.T) {
	for _, s := range []string{"member", "viewer"} {
		if _, err := ParseGrantableRole(s); err != nil {
			t.Errorf("%q: %v", s, err)
		}
	}
	for _, s := range []string{"owner", "admin", ""} {
		if _, err := ParseGrantableRole(s); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", s, err)
		}
	}
}

func TestParseRole(t *testing.T) {
	for _, s := range []string{"owner", "member", "viewer"} {
		if _, err := ParseRole(s); err != nil {
			t.Errorf("%q: %v", s, err)
		}
	}
	if _, err := ParseRole("admin"); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("got %v", err)
	}
}

func TestParseID(t *testing.T) {
	id := NewID()
	got, err := ParseID(id.String())
	if err != nil || got != id {
		t.Errorf("roundtrip: %v", err)
	}
	if _, err := ParseID("x"); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("got %v", err)
	}
}

func TestRolePermissions(t *testing.T) {
	tests := []struct {
		role                     Role
		owner, stock, master, hh bool
	}{
		{RoleOwner, true, true, true, true},
		{RoleMember, false, true, false, false},
		{RoleViewer, false, false, false, false},
	}
	for _, tt := range tests {
		t.Run(tt.role.String(), func(t *testing.T) {
			if tt.role.IsOwner() != tt.owner || tt.role.CanEditStock() != tt.stock ||
				tt.role.CanManageMaster() != tt.master || tt.role.CanManageHousehold() != tt.hh {
				t.Errorf("unexpected permissions for %s", tt.role)
			}
		})
	}
}

func TestCreate(t *testing.T) {
	o := newResident(t, "o", "オーナー")
	h := Create(mustName(t, "家"), o)
	if len(h.Members) != 1 || !h.Members[0].Role.IsOwner() || h.Owner().Resident.ID != o.ID {
		t.Errorf("unexpected: %+v", h)
	}
}

func TestRequire_NonMemberIsNotFound_InsufficientIsForbidden(t *testing.T) {
	h, _, member, viewer := fixture(t)
	outsider := resident.NewID()
	for name, f := range map[string]func(resident.ID) error{
		"member": h.RequireMember, "stock": h.RequireCanEditStock,
		"master": h.RequireCanManageMaster, "household": h.RequireCanManageHousehold,
	} {
		if err := f(outsider); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("%s: got %v", name, err)
		}
	}
	if err := h.RequireMember(viewer.ID); err != nil {
		t.Errorf("viewer member: %v", err)
	}
	if err := h.RequireCanEditStock(viewer.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("viewer stock: %v", err)
	}
	if err := h.RequireCanManageMaster(member.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member master: %v", err)
	}
	if err := h.RequireCanManageHousehold(member.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member household: %v", err)
	}
}

func TestRename(t *testing.T) {
	h, owner, member, _ := fixture(t)
	got, err := h.Rename(owner.ID, mustName(t, "新名"))
	if err != nil || got.Name.String() != "新名" || h.Name.String() != "わが家" {
		t.Errorf("owner: %v %q", err, got.Name)
	}
	if _, err := h.Rename(member.ID, mustName(t, "x")); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member: %v", err)
	}
	if _, err := h.Rename(resident.NewID(), mustName(t, "x")); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("outsider: %v", err)
	}
}

func TestJoin_ExistingMemberIsNoop(t *testing.T) {
	h, owner, _, viewer := fixture(t)
	n := len(h.Members)
	h2 := h.Join(viewer, RoleMember)
	r, _ := h2.RoleOf(viewer.ID)
	if len(h2.Members) != n || r.CanEditStock() {
		t.Errorf("viewer changed: %v", r)
	}
	h3 := h.Join(owner, RoleViewer)
	if !h3.Owner().Role.IsOwner() || len(h3.Members) != n {
		t.Errorf("owner changed")
	}
}

func TestChangeRole(t *testing.T) {
	h, owner, member, _ := fixture(t)
	got, err := h.ChangeRole(owner.ID, member.ID, RoleViewer)
	if err != nil {
		t.Fatal(err)
	}
	if r, _ := got.RoleOf(member.ID); r.CanEditStock() {
		t.Errorf("not changed: %v", r)
	}
	if r, _ := h.RoleOf(member.ID); !r.CanEditStock() {
		t.Errorf("original mutated: %v", r)
	}
	tests := []struct {
		name          string
		actor, target resident.ID
		role          Role
		want          error
	}{
		{"owner target", owner.ID, owner.ID, RoleViewer, domain.ErrConflict},
		{"grant owner", owner.ID, member.ID, RoleOwner, domain.ErrValidation},
		{"non-member target", owner.ID, resident.NewID(), RoleViewer, domain.ErrNotFound},
		{"member actor", member.ID, member.ID, RoleViewer, domain.ErrForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := h.ChangeRole(tt.actor, tt.target, tt.role); !errors.Is(err, tt.want) {
				t.Errorf("got %v want %v", err, tt.want)
			}
		})
	}
}

func TestRemoveMember(t *testing.T) {
	h, owner, member, viewer := fixture(t)
	got, err := h.RemoveMember(owner.ID, viewer.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := got.RoleOf(viewer.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("still member: %v", err)
	}
	if len(h.Members) != 3 || h.Members[2].Resident.ID != viewer.ID {
		t.Errorf("original mutated")
	}
	if _, err := h.RemoveMember(owner.ID, owner.ID); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("owner: %v", err)
	}
	if _, err := h.RemoveMember(member.ID, viewer.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member actor: %v", err)
	}
	if _, err := h.RemoveMember(owner.ID, resident.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("outsider target: %v", err)
	}
}

func TestLeave(t *testing.T) {
	h, owner, _, viewer := fixture(t)
	got, err := h.Leave(viewer.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := got.RoleOf(viewer.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("still member: %v", err)
	}
	if _, err := h.RoleOf(viewer.ID); err != nil {
		t.Errorf("original mutated: %v", err)
	}
	if _, err := h.Leave(owner.ID); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("owner: %v", err)
	}
	if _, err := h.Leave(resident.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("outsider: %v", err)
	}
}
