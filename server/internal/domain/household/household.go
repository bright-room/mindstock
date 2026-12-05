// Package household は世帯集約(メンバー・役割・招待)のドメインモデル。
package household

import (
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

const maxNameLength = 30

type ID uuid.UUID

func NewID() ID {
	return ID(uuid.Must(uuid.NewV7()))
}

func ParseID(s string) (ID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return ID{}, fmt.Errorf("%w: invalid household id %q", domain.ErrValidation, s)
	}
	return ID(u), nil
}

func (id ID) String() string {
	return uuid.UUID(id).String()
}

// Name は世帯名。trim 後 1〜30 文字(rune 数)。
type Name struct {
	v string
}

func NewName(raw string) (Name, error) {
	v := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(v)
	if n < 1 || n > maxNameLength {
		return Name{}, fmt.Errorf("%w: household name must be 1-%d characters", domain.ErrValidation, maxNameLength)
	}
	return Name{v: v}, nil
}

func (n Name) String() string {
	return n.v
}

type Role string

const (
	RoleOwner  Role = "owner"
	RoleMember Role = "member"
	RoleViewer Role = "viewer"
)

// ParseRole は 3 種すべてを受け付ける(DB 復元用)。
func ParseRole(s string) (Role, error) {
	switch Role(s) {
	case RoleOwner, RoleMember, RoleViewer:
		return Role(s), nil
	}
	return "", fmt.Errorf("%w: unknown role %q", domain.ErrValidation, s)
}

// ParseGrantableRole は付与できる役割(member / viewer)だけを受け付ける。
func ParseGrantableRole(s string) (Role, error) {
	switch Role(s) {
	case RoleMember, RoleViewer:
		return Role(s), nil
	}
	return "", fmt.Errorf("%w: role %q cannot be granted", domain.ErrValidation, s)
}

func (r Role) String() string { return string(r) }

func (r Role) IsOwner() bool { return r == RoleOwner }

func (r Role) CanEditStock() bool { return r == RoleOwner || r == RoleMember }

func (r Role) CanManageMaster() bool { return r == RoleOwner }

func (r Role) CanManageHousehold() bool { return r == RoleOwner }

type Member struct {
	Resident resident.Resident
	Role     Role
}

// Household は世帯集約。Members の先頭はオーナー、以降は参加順。
// 更新メソッドは元の値を変更せず、新しい Household を返す。
type Household struct {
	ID      ID
	Name    Name
	Members []Member
}

func Create(name Name, owner resident.Resident) Household {
	return Household{
		ID:      NewID(),
		Name:    name,
		Members: []Member{{Resident: owner, Role: RoleOwner}},
	}
}

func (h Household) Owner() Member {
	return h.Members[0]
}

func (h Household) find(id resident.ID) (int, bool) {
	i := slices.IndexFunc(h.Members, func(m Member) bool { return m.Resident.ID == id })
	return i, i >= 0
}

func (h Household) RoleOf(id resident.ID) (Role, error) {
	i, ok := h.find(id)
	if !ok {
		return "", fmt.Errorf("%w: not a member of the household", domain.ErrNotFound)
	}
	return h.Members[i].Role, nil
}

func (h Household) RequireMember(actor resident.ID) error {
	_, err := h.RoleOf(actor)
	return err
}

func (h Household) require(actor resident.ID, allowed func(Role) bool, what string) error {
	role, err := h.RoleOf(actor)
	if err != nil {
		return err
	}
	if !allowed(role) {
		return fmt.Errorf("%w: not allowed to %s", domain.ErrForbidden, what)
	}
	return nil
}

func (h Household) RequireCanEditStock(actor resident.ID) error {
	return h.require(actor, Role.CanEditStock, "edit stock")
}

func (h Household) RequireCanManageMaster(actor resident.ID) error {
	return h.require(actor, Role.CanManageMaster, "manage master")
}

func (h Household) RequireCanManageHousehold(actor resident.ID) error {
	return h.require(actor, Role.CanManageHousehold, "manage household")
}

func (h Household) Rename(actor resident.ID, name Name) (Household, error) {
	if err := h.RequireCanManageHousehold(actor); err != nil {
		return Household{}, err
	}
	h.Name = name
	return h, nil
}

// Join は r を指定の役割で参加させる。既にメンバーなら役割を変えず h をそのまま返す。
func (h Household) Join(r resident.Resident, role Role) Household {
	if _, ok := h.find(r.ID); ok {
		return h
	}
	h.Members = append(slices.Clone(h.Members), Member{Resident: r, Role: role})
	return h
}

// targetOfManagement は世帯管理の権限・対象の存在・対象がオーナーでないことを検証し、対象の位置を返す。
func (h Household) targetOfManagement(actor, target resident.ID) (int, error) {
	if err := h.RequireCanManageHousehold(actor); err != nil {
		return 0, err
	}
	i, ok := h.find(target)
	if !ok {
		return 0, fmt.Errorf("%w: target is not a member of the household", domain.ErrNotFound)
	}
	if h.Members[i].Role.IsOwner() {
		return 0, fmt.Errorf("%w: the owner cannot be changed or removed", domain.ErrConflict)
	}
	return i, nil
}

func (h Household) ChangeRole(actor, target resident.ID, role Role) (Household, error) {
	i, err := h.targetOfManagement(actor, target)
	if err != nil {
		return Household{}, err
	}
	if role.IsOwner() {
		return Household{}, fmt.Errorf("%w: owner role cannot be granted", domain.ErrValidation)
	}
	h.Members = slices.Clone(h.Members)
	h.Members[i].Role = role
	return h, nil
}

func (h Household) RemoveMember(actor, target resident.ID) (Household, error) {
	i, err := h.targetOfManagement(actor, target)
	if err != nil {
		return Household{}, err
	}
	h.Members = slices.Delete(slices.Clone(h.Members), i, i+1)
	return h, nil
}

// Leave は actor を退出させる。権限は不要だが、オーナーは退出できない。
func (h Household) Leave(actor resident.ID) (Household, error) {
	i, ok := h.find(actor)
	if !ok {
		return Household{}, fmt.Errorf("%w: not a member of the household", domain.ErrNotFound)
	}
	if h.Members[i].Role.IsOwner() {
		return Household{}, fmt.Errorf("%w: the owner cannot leave", domain.ErrConflict)
	}
	h.Members = slices.Delete(slices.Clone(h.Members), i, i+1)
	return h, nil
}
