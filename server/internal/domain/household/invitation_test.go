package household

import (
	"errors"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
)

func TestNewCode(t *testing.T) {
	c, err := NewCode(" k7m2pq ")
	if err != nil {
		t.Fatal(err)
	}
	if c.String() != "K7M2PQ" {
		t.Errorf("got %q", c.String())
	}
	for _, raw := range []string{"K7M2P", "K7M2PQR", "K7M2P0", "K7M2PI", "K7M2PO", "K7M2P1"} {
		if _, err := NewCode(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("NewCode(%q) = %v, want ErrValidation", raw, err)
		}
	}
}

func TestGenerateCode(t *testing.T) {
	for range 1000 {
		c := GenerateCode()
		if _, err := NewCode(c.String()); err != nil {
			t.Fatalf("generated invalid code %q: %v", c.String(), err)
		}
	}
}

func TestIssueInvitation(t *testing.T) {
	h, owner, member, _ := fixture(t)
	outsider := newResident(t, "x", "部外者")

	inv, err := h.IssueInvitation(owner.ID, RoleMember)
	if err != nil {
		t.Fatal(err)
	}
	if inv.Revoked || inv.HouseholdID != h.ID || inv.Role != RoleMember {
		t.Errorf("unexpected invitation: %+v", inv)
	}
	if _, err := NewCode(inv.Code.String()); err != nil {
		t.Errorf("invalid code: %v", err)
	}

	if _, err := h.IssueInvitation(member.ID, RoleMember); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member: got %v, want ErrForbidden", err)
	}
	if _, err := h.IssueInvitation(outsider.ID, RoleMember); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("outsider: got %v, want ErrNotFound", err)
	}
	if _, err := h.IssueInvitation(owner.ID, RoleOwner); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("owner role: got %v, want ErrValidation", err)
	}
}

func TestRevokeInvitation(t *testing.T) {
	h, owner, member, _ := fixture(t)
	inv, err := h.IssueInvitation(owner.ID, RoleViewer)
	if err != nil {
		t.Fatal(err)
	}

	revoked, err := h.RevokeInvitation(owner.ID, inv)
	if err != nil {
		t.Fatal(err)
	}
	if !revoked.Revoked || inv.Revoked {
		t.Errorf("revoked=%v original=%v", revoked.Revoked, inv.Revoked)
	}

	again, err := h.RevokeInvitation(owner.ID, revoked)
	if err != nil || !again.Revoked {
		t.Errorf("re-revoke: %+v, %v", again, err)
	}

	if _, err := h.RevokeInvitation(member.ID, inv); !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("member: got %v, want ErrForbidden", err)
	}

	other := Create(mustName(t, "別の家"), owner)
	if _, err := other.RevokeInvitation(owner.ID, inv); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("other household: got %v, want ErrNotFound", err)
	}
}

func TestRequireUsable(t *testing.T) {
	h, owner, _, _ := fixture(t)
	inv, err := h.IssueInvitation(owner.ID, RoleMember)
	if err != nil {
		t.Fatal(err)
	}
	if err := inv.RequireUsable(); err != nil {
		t.Errorf("active: %v", err)
	}
	revoked, _ := h.RevokeInvitation(owner.ID, inv)
	if err := revoked.RequireUsable(); !errors.Is(err, domain.ErrConflict) {
		t.Errorf("revoked: got %v, want ErrConflict", err)
	}
}
