// Package resident は居住者(利用者)のドメインモデル。
package resident

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const maxDisplayNameLength = 100

type ID uuid.UUID

func NewID() ID {
	return ID(uuid.Must(uuid.NewV7()))
}

func ParseID(s string) (ID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return ID{}, fmt.Errorf("%w: invalid resident id %q", domain.ErrValidation, s)
	}
	return ID(u), nil
}

func (id ID) String() string {
	return uuid.UUID(id).String()
}

type DisplayName struct {
	v string
}

func NewDisplayName(raw string) (DisplayName, error) {
	v := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(v)
	if n < 1 || n > maxDisplayNameLength {
		return DisplayName{}, fmt.Errorf("%w: display name must be 1-%d characters", domain.ErrValidation, maxDisplayNameLength)
	}
	return DisplayName{v: v}, nil
}

func (n DisplayName) String() string {
	return n.v
}

type AuthSubject struct {
	v string
}

func NewAuthSubject(raw string) (AuthSubject, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		return AuthSubject{}, fmt.Errorf("%w: auth subject must not be blank", domain.ErrValidation)
	}
	return AuthSubject{v: v}, nil
}

func (s AuthSubject) String() string {
	return s.v
}

type Resident struct {
	ID          ID
	Subject     AuthSubject
	DisplayName DisplayName
}

func Register(subject AuthSubject, name DisplayName) Resident {
	return Resident{ID: NewID(), Subject: subject, DisplayName: name}
}

func (r Resident) Rename(name DisplayName) Resident {
	r.DisplayName = name
	return r
}
