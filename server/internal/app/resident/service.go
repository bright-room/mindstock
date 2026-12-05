// Package resident は居住者(利用者)の登録とセッションのユースケース。
package resident

import (
	"context"
	"errors"
	"fmt"

	"github.com/bright-room/mindstock/server/internal/app"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

type Service struct {
	repo       Repository
	households apphousehold.Repository
	tx         app.TxRunner
	pub        app.Publisher
}

func NewService(repo Repository, households apphousehold.Repository, tx app.TxRunner, pub app.Publisher) *Service {
	return &Service{repo: repo, households: households, tx: tx, pub: pub}
}

// Resolve は subject に対応する居住者を返す。未登録は domain.ErrNotFound をそのまま返す。
func (s *Service) Resolve(ctx context.Context, sub dresident.AuthSubject) (dresident.Resident, error) {
	return s.repo.FindBySubject(ctx, sub)
}

// Register は subject の居住者を新規登録する。既登録は domain.ErrConflict を返す。
// 検索が NotFound 以外で失敗した場合は未登録とみなさず、そのエラーを返す。
func (s *Service) Register(ctx context.Context, sub dresident.AuthSubject, name dresident.DisplayName) (dresident.Resident, error) {
	var created dresident.Resident
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		_, err := s.repo.FindBySubject(ctx, sub)
		switch {
		case err == nil:
			return fmt.Errorf("subject %s: %w", sub, domain.ErrConflict)
		case !errors.Is(err, domain.ErrNotFound):
			return err
		}

		created = dresident.Register(sub, name)
		return s.repo.Create(ctx, created)
	})
	if err != nil {
		return dresident.Resident{}, err
	}
	return created, nil
}

// Rename は居住者の表示名を変更する。対象がなければ domain.ErrNotFound をラップしたエラーを返す。
func (s *Service) Rename(ctx context.Context, id dresident.ID, name dresident.DisplayName) (dresident.Resident, error) {
	var renamed dresident.Resident
	var joined []dhousehold.Household
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		current, err := s.repo.FindByID(ctx, id)
		if err != nil {
			return err
		}
		renamed = current.Rename(name)
		if err := s.repo.Save(ctx, renamed); err != nil {
			return err
		}
		joined, err = s.households.ListByMember(ctx, id)
		return err
	})
	if err != nil {
		return dresident.Resident{}, err
	}
	// 名前は履歴やメンバー一覧に出るので、本人が属する全世帯に知らせる。
	for _, h := range joined {
		s.pub.Publish(app.HouseholdChanged{Household: h.ID})
	}
	return renamed, nil
}
