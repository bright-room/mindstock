package httpapi

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	"github.com/bright-room/mindstock/server/internal/app/stock/stocktest"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/events"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

const (
	tokOwner  = "Bearer good-owner"
	tokMember = "Bearer good-member"
	tokOther  = "Bearer good-other"
)

// householdEnv は 3 人(owner / member / other)を登録済みにした環境。
type householdEnv struct {
	e       *gin.Engine
	svc     *apphousehold.Service
	repo    *fakeRepo
	catalog *producttest.Catalog
	wanted  *stocktest.Wanted
	broker  *events.Broker
}

func newHouseholdEnv(t *testing.T) householdEnv {
	t.Helper()
	repo := newRepo()
	cat := producttest.NewCatalog()
	s := newServices(cat)
	e := newEngineWith(repo, s)
	for tok, name := range map[string]string{tokOwner: "オーナー", tokMember: "メンバー", tokOther: "他人"} {
		if w := do(e, "POST", "/api/residents", tok, `{"displayName":"`+name+`"}`); w.Code != 201 {
			t.Fatalf("register %s: %d %s", name, w.Code, w.Body.String())
		}
	}
	return householdEnv{e: e, svc: s.households, repo: repo, catalog: cat, wanted: s.wanted, broker: s.broker}
}

func (h householdEnv) resident(t *testing.T, sub string) dresident.Resident {
	t.Helper()
	s, err := dresident.NewAuthSubject(sub)
	if err != nil {
		t.Fatal(err)
	}
	r, err := h.repo.FindBySubject(context.Background(), s)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func (h householdEnv) createHousehold(t *testing.T, token string) api.Household {
	t.Helper()
	w := do(h.e, "POST", "/api/households", token, `{"name":"我が家"}`)
	if w.Code != 201 {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	var hh api.Household
	decode(t, w, &hh)
	return hh
}

// join は招待経路(別タスク)を介さず、サービスで直接 sub の居住者を role で参加させる。
func (h householdEnv) join(t *testing.T, hh api.Household, sub string, role dhousehold.Role) {
	t.Helper()
	ctx := context.Background()
	owner := h.resident(t, "owner")
	inv, err := h.svc.IssueInvitation(ctx, owner.ID, dhousehold.ID(hh.Id), role)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.Join(ctx, h.resident(t, sub), inv.Code); err != nil {
		t.Fatal(err)
	}
}

func TestListHouseholds_Empty(t *testing.T) {
	env := newHouseholdEnv(t)
	w := do(env.e, "GET", "/api/households", tokOwner, "")
	if w.Code != 200 {
		t.Fatalf("status = %d", w.Code)
	}
	if got := strings.TrimSpace(w.Body.String()); got != `{"households":[]}` {
		t.Fatalf("body = %s", got)
	}
}

func TestCreateHousehold(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	if hh.Name != "我が家" || hh.MyRole != api.Role("owner") {
		t.Fatalf("got %+v", hh)
	}
	if len(hh.Members) != 1 || hh.Members[0].DisplayName != "オーナー" || hh.Members[0].Role != api.Role("owner") {
		t.Fatalf("members = %+v", hh.Members)
	}

	w := do(env.e, "POST", "/api/households", tokOwner, `{"name":"`+strings.Repeat("あ", 31)+`"}`)
	wantError(t, w, 400, api.ErrorCodeValidation)
}

func TestHouseholdEndpoints_Unregistered(t *testing.T) {
	w := do(newEngine(newRepo()), "GET", "/api/households", "Bearer good-nobody", "")
	wantError(t, w, 403, api.ErrorCodeNotRegistered)
}

func TestRenameHousehold_NonMember404_Member403(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleMember)
	path := "/api/households/" + hh.Id.String()

	wantError(t, do(env.e, "PATCH", path, tokOther, `{"name":"新"}`), 404, api.ErrorCodeNotFound)
	wantError(t, do(env.e, "PATCH", path, tokMember, `{"name":"新"}`), 403, api.ErrorCodeForbidden)

	w := do(env.e, "PATCH", path, tokOwner, `{"name":"新"}`)
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var got api.Household
	decode(t, w, &got)
	if got.Name != "新" {
		t.Fatalf("name = %q", got.Name)
	}
}

func TestLeaveHousehold(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleViewer)
	path := "/api/households/" + hh.Id.String() + "/leave"

	if w := do(env.e, "POST", path, tokMember, ""); w.Code != 204 {
		t.Fatalf("viewer leave: %d %s", w.Code, w.Body.String())
	}
	wantError(t, do(env.e, "POST", path, tokOwner, ""), 409, api.ErrorCodeConflict)
}

func TestChangeMemberRole(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleViewer)
	owner := env.resident(t, "owner")
	member := env.resident(t, "member")
	base := "/api/households/" + hh.Id.String() + "/members/"

	wantError(t, do(env.e, "PATCH", base+member.ID.String(), tokOwner, `{"role":"owner"}`), 400, api.ErrorCodeValidation)
	wantError(t, do(env.e, "PATCH", base+owner.ID.String(), tokOwner, `{"role":"member"}`), 409, api.ErrorCodeConflict)

	w := do(env.e, "PATCH", base+member.ID.String(), tokOwner, `{"role":"member"}`)
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var got api.Household
	decode(t, w, &got)
	var found bool
	for _, m := range got.Members {
		if m.ResidentId.String() == member.ID.String() {
			found = true
			if m.Role != api.Role("member") {
				t.Fatalf("role = %q", m.Role)
			}
		}
	}
	if !found {
		t.Fatalf("member not in %+v", got.Members)
	}
}

func TestRemoveMember(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleMember)
	member := env.resident(t, "member")

	w := do(env.e, "DELETE", "/api/households/"+hh.Id.String()+"/members/"+member.ID.String(), tokOwner, "")
	if w.Code != 204 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	w = do(env.e, "GET", "/api/households", tokMember, "")
	if got := strings.TrimSpace(w.Body.String()); got != `{"households":[]}` {
		t.Fatalf("body = %s", got)
	}
}

// revokeInvitations=true なら、外すと同時に世帯の有効な招待も失効する。指定が無ければ招待は残る。
func TestRemoveMember_RevokeInvitations(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleMember)
	member := env.resident(t, "member")
	inv := env.issue(t, hh, tokOwner, "viewer")
	path := "/api/households/" + hh.Id.String() + "/members/" + member.ID.String()

	w := do(env.e, "DELETE", path+"?revokeInvitations=true", tokOwner, "")
	if w.Code != 204 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	wantError(t, do(env.e, "GET", "/api/invitations/"+inv.Code, tokOther, ""), 409, api.ErrorCodeConflict)
	wantError(t, do(env.e, "DELETE", path+"?revokeInvitations=yes", tokOwner, ""), 400, api.ErrorCodeValidation)
}

func TestHouseholdID_Malformed(t *testing.T) {
	env := newHouseholdEnv(t)
	wantError(t, do(env.e, "PATCH", "/api/households/not-a-uuid", tokOwner, `{"name":"x"}`), 400, api.ErrorCodeValidation)
}

func (h householdEnv) issue(t *testing.T, hh api.Household, token, role string) api.Invitation {
	t.Helper()
	w := do(h.e, "POST", "/api/households/"+hh.Id.String()+"/invitations", token, `{"role":"`+role+`"}`)
	if w.Code != 201 {
		t.Fatalf("issue: %d %s", w.Code, w.Body.String())
	}
	var inv api.Invitation
	decode(t, w, &inv)
	return inv
}

func TestIssueAndListInvitations(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	path := "/api/households/" + hh.Id.String() + "/invitations"

	w := do(env.e, "GET", path, tokOwner, "")
	if got := strings.TrimSpace(w.Body.String()); w.Code != 200 || got != `{"invitations":[]}` {
		t.Fatalf("empty list: %d %s", w.Code, got)
	}
	env.join(t, hh, "member", dhousehold.RoleMember)
	// join ヘルパーが発行した招待が既に 1 件ある。
	w = do(env.e, "GET", path, tokOwner, "")
	var before api.InvitationList
	decode(t, w, &before)

	inv := env.issue(t, hh, tokOwner, "viewer")
	if len(inv.Code) != 6 || inv.Role != api.GrantableRole("viewer") {
		t.Fatalf("issued = %+v", inv)
	}

	w = do(env.e, "GET", path, tokOwner, "")
	var list api.InvitationList
	decode(t, w, &list)
	if w.Code != 200 || len(list.Invitations) != len(before.Invitations)+1 || !slices.Contains(list.Invitations, inv) {
		t.Fatalf("list: %d %+v", w.Code, list)
	}

	wantError(t, do(env.e, "GET", path, tokMember, ""), 403, api.ErrorCodeForbidden)
}

func TestIssueInvitation_OwnerRole400(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	w := do(env.e, "POST", "/api/households/"+hh.Id.String()+"/invitations", tokOwner, `{"role":"owner"}`)
	wantError(t, w, 400, api.ErrorCodeValidation)
}

func TestRevokeInvitation(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	inv := env.issue(t, hh, tokOwner, "member")
	base := "/api/households/" + hh.Id.String() + "/invitations"

	if w := do(env.e, "DELETE", base+"/"+inv.Code, tokOwner, ""); w.Code != 204 {
		t.Fatalf("revoke: %d %s", w.Code, w.Body.String())
	}
	w := do(env.e, "GET", base, tokOwner, "")
	if got := strings.TrimSpace(w.Body.String()); got != `{"invitations":[]}` {
		t.Fatalf("list = %s", got)
	}
	wantError(t, do(env.e, "GET", "/api/invitations/"+inv.Code, tokOther, ""), 409, api.ErrorCodeConflict)
}

func TestPreviewInvitation_Normalizes(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	inv := env.issue(t, hh, tokOwner, "viewer")

	w := do(env.e, "GET", "/api/invitations/%20"+strings.ToLower(inv.Code)+"%20", tokOther, "")
	if w.Code != 200 {
		t.Fatalf("preview: %d %s", w.Code, w.Body.String())
	}
	var p api.InvitationPreview
	decode(t, w, &p)
	if p.HouseholdName != "我が家" || p.Role != api.GrantableRole("viewer") {
		t.Fatalf("preview = %+v", p)
	}

	wantError(t, do(env.e, "GET", "/api/invitations/IIIIII", tokOther, ""), 400, api.ErrorCodeValidation)
	wantError(t, do(env.e, "GET", "/api/invitations/"+notIssuedCode(inv.Code), tokOther, ""), 404, api.ErrorCodeNotFound)
}

// 存在しないコードの照会・参加が上限に達すると、正しいコードでも 429 too_many_requests になる。
func TestInvitation_TooManyAttempts(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	inv := env.issue(t, hh, tokOwner, "viewer")
	unknown := notIssuedCode(inv.Code)
	for range dhousehold.MaxFailedAttempts {
		wantError(t, do(env.e, "GET", "/api/invitations/"+unknown, tokOther, ""), 404, api.ErrorCodeNotFound)
	}
	wantError(t, do(env.e, "GET", "/api/invitations/"+inv.Code, tokOther, ""), 429, api.ErrorCodeTooManyRequests)
	wantError(t, do(env.e, "POST", "/api/invitations/"+inv.Code+"/join", tokOther, ""), 429, api.ErrorCodeTooManyRequests)
}

// notIssuedCode は有効な形式で、used とは異なるコードを返す。
func notIssuedCode(used string) string {
	if used == "222222" {
		return "333333"
	}
	return "222222"
}

func TestJoinHousehold(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	inv := env.issue(t, hh, tokOwner, "viewer")
	path := "/api/invitations/" + inv.Code + "/join"

	w := do(env.e, "POST", path, tokOther, "")
	if w.Code != 200 {
		t.Fatalf("join: %d %s", w.Code, w.Body.String())
	}
	var joined api.Household
	decode(t, w, &joined)
	if joined.MyRole != api.Role("viewer") || len(joined.Members) != 2 {
		t.Fatalf("joined = %+v", joined)
	}

	w = do(env.e, "POST", path, tokOther, "")
	if w.Code != 200 {
		t.Fatalf("rejoin: %d %s", w.Code, w.Body.String())
	}
	var again api.Household
	decode(t, w, &again)
	if len(again.Members) != 2 || again.MyRole != api.Role("viewer") {
		t.Fatalf("rejoined = %+v", again)
	}
}
