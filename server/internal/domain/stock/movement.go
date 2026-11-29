package stock

import (
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

const maxTextLength = 255

// MovementID は永続化済みの変動 ID。1 以上。
type MovementID struct {
	v int64
}

func NewMovementID(n int64) (MovementID, error) {
	if n < 1 {
		return MovementID{}, fmt.Errorf("%w: movement id must be 1 or more", domain.ErrValidation)
	}
	return MovementID{v: n}, nil
}

func ParseMovementID(s string) (MovementID, error) {
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return MovementID{}, fmt.Errorf("%w: invalid movement id %q", domain.ErrValidation, s)
	}
	return NewMovementID(n)
}

func (id MovementID) Int64() int64 {
	return id.v
}

// Kind は変動の種類。
type Kind string

const (
	KindReplenishment Kind = "replenishment"
	KindConsumption   Kind = "consumption"
	KindCorrection    Kind = "correction"
)

func ParseKind(s string) (Kind, error) {
	switch Kind(s) {
	case KindReplenishment, KindConsumption, KindCorrection:
		return Kind(s), nil
	}
	return "", fmt.Errorf("%w: unknown movement kind %q", domain.ErrValidation, s)
}

func (k Kind) String() string { return string(k) }

func (k Kind) IsReplenishment() bool { return k == KindReplenishment }
func (k Kind) IsConsumption() bool   { return k == KindConsumption }
func (k Kind) IsCorrection() bool    { return k == KindCorrection }

// IsBase は補充か消費(訂正の対象になりうる変動)かを返す。
func (k Kind) IsBase() bool { return k.IsReplenishment() || k.IsConsumption() }

// Note は補充・消費のメモ。trim 後 0〜255 文字(rune 数)。
type Note struct {
	v string
}

func NewNote(raw string) (Note, error) {
	v := strings.TrimSpace(raw)
	if utf8.RuneCountInString(v) > maxTextLength {
		return Note{}, fmt.Errorf("%w: note must be at most %d characters", domain.ErrValidation, maxTextLength)
	}
	return Note{v: v}, nil
}

func (n Note) String() string { return n.v }

// Reason は訂正の理由。trim 後 1〜255 文字(rune 数)。
type Reason struct {
	v string
}

func NewReason(raw string) (Reason, error) {
	v := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(v)
	if n < 1 || n > maxTextLength {
		return Reason{}, fmt.Errorf("%w: reason must be 1-%d characters", domain.ErrValidation, maxTextLength)
	}
	return Reason{v: v}, nil
}

func (r Reason) String() string { return r.v }

// Movement は在庫の変動 1 件。補充・消費・訂正のいずれか。
// ID のゼロ値は未永続化を表す。target / reason は訂正のときだけ値を持つ。
type Movement struct {
	id         MovementID
	kind       Kind
	quantity   Quantity
	occurredAt time.Time
	actor      resident.ID
	note       Note
	target     MovementID
	reason     Reason
}

func NewReplenishment(q Quantity, at time.Time, actor resident.ID, note Note) Movement {
	return Movement{kind: KindReplenishment, quantity: q, occurredAt: at, actor: actor, note: note}
}

func NewConsumption(q Quantity, at time.Time, actor resident.ID, note Note) Movement {
	return Movement{kind: KindConsumption, quantity: q, occurredAt: at, actor: actor, note: note}
}

func NewCorrection(target MovementID, q Quantity, at time.Time, actor resident.ID, reason Reason) Movement {
	return Movement{kind: KindCorrection, quantity: q, occurredAt: at, actor: actor, target: target, reason: reason}
}

// RestoreMovement は永続化済みの変動を復元する。
// 種類と target / reason の組が矛盾する行はデータ破損として error にする。補充・消費の reason は無視する。
func RestoreMovement(id MovementID, kind Kind, q Quantity, at time.Time, actor resident.ID, note Note, target MovementID, reason Reason) (Movement, error) {
	m := Movement{id: id, kind: kind, quantity: q, occurredAt: at, actor: actor}
	switch {
	case kind.IsCorrection():
		if target == (MovementID{}) || reason == (Reason{}) {
			return Movement{}, fmt.Errorf("corrupt movement %d: correction without target or reason", id.v)
		}
		m.target = target
		m.reason = reason
	case kind.IsBase():
		if target != (MovementID{}) {
			return Movement{}, fmt.Errorf("corrupt movement %d: %s with target", id.v, kind)
		}
		m.note = note
	default:
		return Movement{}, fmt.Errorf("corrupt movement %d: unknown kind %q", id.v, kind)
	}
	return m, nil
}

// ID は永続化済みのときだけ ok が true になる。
func (m Movement) ID() (MovementID, bool) {
	return m.id, m.id != MovementID{}
}

func (m Movement) Kind() Kind { return m.kind }

func (m Movement) Quantity() Quantity { return m.quantity }

func (m Movement) OccurredAt() time.Time { return m.occurredAt }

func (m Movement) Actor() resident.ID { return m.actor }

func (m Movement) Note() Note { return m.note }

// Correction は訂正のときだけ対象と理由を返し、ok が true になる。
func (m Movement) Correction() (MovementID, Reason, bool) {
	if !m.kind.IsCorrection() {
		return MovementID{}, Reason{}, false
	}
	return m.target, m.reason, true
}
