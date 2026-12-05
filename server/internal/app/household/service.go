// Package household は世帯・メンバー・招待のユースケース。
package household

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

const maxCodeAttempts = 3

// InvitationPreview は招待コードから分かる、参加前に見せてよい情報。
type InvitationPreview struct {
	HouseholdName dhousehold.Name
	Role          dhousehold.Role
}

type Service struct {
	households  Repository
	invitations InvitationRepository
	attempts    AttemptRepository
	tx          app.TxRunner
	pub         app.Publisher
	now         func() time.Time
}

func NewService(households Repository, invitations InvitationRepository, attempts AttemptRepository, tx app.TxRunner, pub app.Publisher, now func() time.Time) *Service {
	return &Service{households: households, invitations: invitations, attempts: attempts, tx: tx, pub: pub, now: now}
}

// Create は actor をオーナーとする世帯を作成する。
func (s *Service) Create(ctx context.Context, actor dresident.Resident, name dhousehold.Name) (dhousehold.Household, error) {
	h := dhousehold.Create(name, actor)
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		return s.households.Create(ctx, h)
	})
	if err != nil {
		return dhousehold.Household{}, err
	}
	return h, nil
}

// List は actor が所属する世帯を返す。
func (s *Service) List(ctx context.Context, actor dresident.ID) ([]dhousehold.Household, error) {
	return s.households.ListByMember(ctx, actor)
}

// RequireMember は actor が世帯 hid のメンバーであることを確かめる。非メンバー・世帯なしは ErrNotFound。
func (s *Service) RequireMember(ctx context.Context, actor dresident.ID, hid dhousehold.ID) error {
	h, err := s.households.FindByID(ctx, hid)
	if err != nil {
		return err
	}
	return h.RequireMember(actor)
}

// update は世帯をロックして読み、fn で更新した結果を保存して返す。
func (s *Service) update(ctx context.Context, hid dhousehold.ID, fn func(dhousehold.Household) (dhousehold.Household, error)) (dhousehold.Household, error) {
	var updated dhousehold.Household
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		current, err := s.households.FindByIDForUpdate(ctx, hid)
		if err != nil {
			return err
		}
		updated, err = fn(current)
		if err != nil {
			return err
		}
		return s.households.Save(ctx, updated)
	})
	if err != nil {
		return dhousehold.Household{}, err
	}
	s.pub.Publish(app.HouseholdChanged{Household: hid})
	return updated, nil
}

func (s *Service) Rename(ctx context.Context, actor dresident.ID, hid dhousehold.ID, name dhousehold.Name) (dhousehold.Household, error) {
	return s.update(ctx, hid, func(h dhousehold.Household) (dhousehold.Household, error) {
		return h.Rename(actor, name)
	})
}

func (s *Service) Leave(ctx context.Context, actor dresident.ID, hid dhousehold.ID) error {
	_, err := s.update(ctx, hid, func(h dhousehold.Household) (dhousehold.Household, error) {
		return h.Leave(actor)
	})
	if err != nil {
		return err
	}
	// 同じ人の別タブの購読を閉じるため、本人にも送る。
	s.pub.Publish(app.MembershipRevoked{Household: hid, Resident: actor})
	return nil
}

func (s *Service) ChangeRole(ctx context.Context, actor dresident.ID, hid dhousehold.ID, target dresident.ID, role dhousehold.Role) (dhousehold.Household, error) {
	return s.update(ctx, hid, func(h dhousehold.Household) (dhousehold.Household, error) {
		return h.ChangeRole(actor, target, role)
	})
}

func (s *Service) RemoveMember(ctx context.Context, actor dresident.ID, hid dhousehold.ID, target dresident.ID) (dhousehold.Household, error) {
	return s.removeMember(ctx, actor, hid, target, false)
}

// RemoveMemberAndRevokeInvitations はメンバーを外し、同じトランザクションで世帯の有効な招待もすべて失効させる。
// 外した人が手元の古いコードで再参加できないようにするため。
func (s *Service) RemoveMemberAndRevokeInvitations(ctx context.Context, actor dresident.ID, hid dhousehold.ID, target dresident.ID) (dhousehold.Household, error) {
	return s.removeMember(ctx, actor, hid, target, true)
}

func (s *Service) removeMember(ctx context.Context, actor dresident.ID, hid dhousehold.ID, target dresident.ID, revokeInvitations bool) (dhousehold.Household, error) {
	var removed dhousehold.Household
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		current, err := s.households.FindByIDForUpdate(ctx, hid)
		if err != nil {
			return err
		}
		removed, err = current.RemoveMember(actor, target)
		if err != nil {
			return err
		}
		if err := s.households.Save(ctx, removed); err != nil {
			return err
		}
		if !revokeInvitations {
			return nil
		}
		invs, err := s.invitations.ListUsable(ctx, hid)
		if err != nil {
			return err
		}
		for _, inv := range invs {
			revoked, err := removed.RevokeInvitation(actor, inv)
			if err != nil {
				return err
			}
			if err := s.invitations.Save(ctx, revoked); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return dhousehold.Household{}, err
	}
	s.pub.Publish(app.HouseholdChanged{Household: hid})
	s.pub.Publish(app.MembershipRevoked{Household: hid, Resident: target})
	return removed, nil
}

// IssueInvitation は招待を発行する。コードが衝突したら再採番し、最大 3 回試す。
func (s *Service) IssueInvitation(ctx context.Context, actor dresident.ID, hid dhousehold.ID, role dhousehold.Role) (dhousehold.Invitation, error) {
	var issued dhousehold.Invitation
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		h, err := s.households.FindByIDForUpdate(ctx, hid)
		if err != nil {
			return err
		}
		inv, err := h.IssueInvitation(actor, role)
		if err != nil {
			return err
		}
		for attempt := 1; attempt <= maxCodeAttempts; attempt++ {
			err := s.invitations.Create(ctx, inv)
			if err == nil {
				issued = inv
				return nil
			}
			if !errors.Is(err, domain.ErrConflict) {
				return err
			}
			inv.Code = dhousehold.GenerateCode()
		}
		return fmt.Errorf("issue invitation: code collision after %d attempts", maxCodeAttempts)
	})
	if err != nil {
		return dhousehold.Invitation{}, err
	}
	s.pub.Publish(app.HouseholdChanged{Household: hid})
	return issued, nil
}

// ListInvitations は世帯の未失効の招待を返す。世帯管理の権限が必要。
func (s *Service) ListInvitations(ctx context.Context, actor dresident.ID, hid dhousehold.ID) ([]dhousehold.Invitation, error) {
	h, err := s.households.FindByID(ctx, hid)
	if err != nil {
		return nil, err
	}
	if err := h.RequireCanManageHousehold(actor); err != nil {
		return nil, err
	}
	return s.invitations.ListUsable(ctx, hid)
}

// RevokeInvitation は hid の世帯の招待を失効させる。他の世帯の招待は ErrNotFound になる。
func (s *Service) RevokeInvitation(ctx context.Context, actor dresident.ID, hid dhousehold.ID, code dhousehold.Code) error {
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		h, err := s.households.FindByIDForUpdate(ctx, hid)
		if err != nil {
			return err
		}
		// 権限のない人にコードの存在を漏らさないよう、権限確認を先に行う。
		if err := h.RequireCanManageHousehold(actor); err != nil {
			return err
		}
		inv, err := s.invitations.FindByCode(ctx, code)
		if err != nil {
			return err
		}
		revoked, err := h.RevokeInvitation(actor, inv)
		if err != nil {
			return err
		}
		return s.invitations.Save(ctx, revoked)
	})
	if err != nil {
		return err
	}
	s.pub.Publish(app.HouseholdChanged{Household: hid})
	return nil
}

// findInvitation は照会・参加で招待コードを引く。総当たりを防ぐため、直近の失敗が上限に達していれば引かずに
// domain.ErrTooManyAttempts を返し、コードが存在しなければ失敗として記録する(上限に達している間は記録しない)。
// 失敗の記録が参加のロールバックで消えないよう、参加のトランザクションとは別に呼び、記録は専用のトランザクションで行う。
func (s *Service) findInvitation(ctx context.Context, actor dresident.ID, code dhousehold.Code) (dhousehold.Invitation, error) {
	failures, err := s.attempts.CountFailuresSince(ctx, actor, dhousehold.AttemptWindowStart(s.now()))
	if err != nil {
		return dhousehold.Invitation{}, err
	}
	if err := failures.RequireAttemptsLeft(); err != nil {
		return dhousehold.Invitation{}, err
	}
	inv, err := s.invitations.FindByCode(ctx, code)
	if errors.Is(err, domain.ErrNotFound) {
		rerr := s.tx.InTx(ctx, func(ctx context.Context) error {
			return s.attempts.RecordFailure(ctx, actor, s.now())
		})
		if rerr != nil {
			return dhousehold.Invitation{}, rerr
		}
	}
	return inv, err
}

// PreviewInvitation は参加前に世帯名と役割を返す。失効済みは ErrConflict。
func (s *Service) PreviewInvitation(ctx context.Context, actor dresident.ID, code dhousehold.Code) (InvitationPreview, error) {
	inv, err := s.findInvitation(ctx, actor, code)
	if err != nil {
		return InvitationPreview{}, err
	}
	if err := inv.RequireUsable(); err != nil {
		return InvitationPreview{}, err
	}
	h, err := s.households.FindByID(ctx, inv.HouseholdID)
	if err != nil {
		return InvitationPreview{}, err
	}
	return InvitationPreview{HouseholdName: h.Name, Role: inv.Role}, nil
}

// Join は招待コードで actor を世帯に参加させる。既にメンバーなら役割は変わらない。
func (s *Service) Join(ctx context.Context, actor dresident.Resident, code dhousehold.Code) (dhousehold.Household, error) {
	inv, err := s.findInvitation(ctx, actor.ID, code)
	if err != nil {
		return dhousehold.Household{}, err
	}
	if err := inv.RequireUsable(); err != nil {
		return dhousehold.Household{}, err
	}
	var joined dhousehold.Household
	err = s.tx.InTx(ctx, func(ctx context.Context) error {
		h, err := s.households.FindByIDForUpdate(ctx, inv.HouseholdID)
		if err != nil {
			return err
		}
		// 失効は世帯ロックを取ってから行われるので、ロック後に読み直して並行する失効を取りこぼさない。
		locked, err := s.invitations.FindByCode(ctx, code)
		if err != nil {
			return err
		}
		if err := locked.RequireUsable(); err != nil {
			return err
		}
		joined = h.Join(actor, locked.Role)
		return s.households.Save(ctx, joined)
	})
	if err != nil {
		return dhousehold.Household{}, err
	}
	s.pub.Publish(app.HouseholdChanged{Household: joined.ID})
	return joined, nil
}
