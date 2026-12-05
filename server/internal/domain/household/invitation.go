package household

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"strings"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

const (
	codeLength = 6
	// 紛らわしい 0 / 1 / I / O を除いた文字集合。
	codeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
)

// Code は招待コード。前後の空白を除き大文字化した、文字集合内の 6 文字。
type Code struct {
	v string
}

func NewCode(raw string) (Code, error) {
	v := strings.ToUpper(strings.TrimSpace(raw))
	if len(v) != codeLength || strings.Trim(v, codeAlphabet) != "" {
		return Code{}, fmt.Errorf("%w: invitation code must be %d characters from the allowed set", domain.ErrValidation, codeLength)
	}
	return Code{v: v}, nil
}

// GenerateCode は文字集合から一様に 6 文字を採番する。
func GenerateCode() Code {
	limit := big.NewInt(int64(len(codeAlphabet)))
	b := make([]byte, codeLength)
	for i := range b {
		n, err := rand.Int(rand.Reader, limit)
		if err != nil {
			panic(fmt.Sprintf("crypto/rand failed: %v", err))
		}
		b[i] = codeAlphabet[n.Int64()]
	}
	return Code{v: string(b)}
}

func (c Code) String() string {
	return c.v
}

// Invitation は世帯への招待。Role は member / viewer のみ。
type Invitation struct {
	Code        Code
	HouseholdID ID
	Role        Role
	Revoked     bool
}

// IssueInvitation は世帯管理の権限を持つ actor が招待を発行する。
func (h Household) IssueInvitation(actor resident.ID, role Role) (Invitation, error) {
	if err := h.RequireCanManageHousehold(actor); err != nil {
		return Invitation{}, err
	}
	if role.IsOwner() {
		return Invitation{}, fmt.Errorf("%w: owner role cannot be granted", domain.ErrValidation)
	}
	return Invitation{Code: GenerateCode(), HouseholdID: h.ID, Role: role}, nil
}

// RevokeInvitation は招待を失効させる。失効済みの招待を再度失効してもエラーにしない。
func (h Household) RevokeInvitation(actor resident.ID, inv Invitation) (Invitation, error) {
	if err := h.RequireCanManageHousehold(actor); err != nil {
		return Invitation{}, err
	}
	if inv.HouseholdID != h.ID {
		return Invitation{}, fmt.Errorf("%w: invitation does not belong to the household", domain.ErrNotFound)
	}
	inv.Revoked = true
	return inv, nil
}

func (i Invitation) RequireUsable() error {
	if i.Revoked {
		return fmt.Errorf("%w: invitation has been revoked", domain.ErrConflict)
	}
	return nil
}
