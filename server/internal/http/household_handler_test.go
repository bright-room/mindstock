package httpapi

import (
	"context"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

const (
	tokOwner  = "Bearer good-owner"
	tokMember = "Bearer good-member"
	tokOther  = "Bearer good-other"
)

// householdEnv は 3 人(owner / member / other)を登録済みにした環境。
type householdEnv struct {
	e    *gin.Engine
	svc  *apphousehold.Service
	repo *fakeRepo
}

func newHouseholdEnv(t *testing.T) householdEnv {
	t.Helper()
	repo := newRepo()
	svc := newHouseholdService()
	e := newEngineWith(repo, svc)
	for tok, name := range map[string]string{tokOwner: "オーナー", tokMember: "メンバー", tokOther: "他人"} {
		if w := do(e, "POST", "/api/residents", tok, `{"displayName":"`+name+`"}`); w.Code != 201 {
			t.Fatalf("register %s: %d %s", name, w.Code, w.Body.String())
		}
	}
	return householdEnv{e: e, svc: svc, repo: repo}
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

func TestHouseholdID_Malformed(t *testing.T) {
	env := newHouseholdEnv(t)
	wantError(t, do(env.e, "PATCH", "/api/households/not-a-uuid", tokOwner, `{"name":"x"}`), 400, api.ErrorCodeValidation)
}
