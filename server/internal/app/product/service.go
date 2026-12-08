// Package product は商品と商品画像のユースケース。
package product

import (
	"context"
	"io"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	appcatalog "github.com/bright-room/mindstock/server/internal/app/catalog"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
)

// View は画面に返す商品。画像があれば presigned URL を持つ。
type View struct {
	Product  dproduct.Product
	imageURL dproduct.ImageURL
	hasImage bool
}

// ImageURL は画像があるときだけ ok が true になる。
func (v View) ImageURL() (dproduct.ImageURL, bool) {
	return v.imageURL, v.hasImage
}

type Service struct {
	products   Repository
	households apphousehold.Repository
	catalog    appcatalog.Repository
	movements  MovementAppender
	images     ImageStorage
	tx         app.TxRunner
	now        func() time.Time
	pub        app.Publisher
}

func NewService(products Repository, households apphousehold.Repository, catalog appcatalog.Repository, movements MovementAppender, images ImageStorage, tx app.TxRunner, now func() time.Time, pub app.Publisher) *Service {
	return &Service{products: products, households: households, catalog: catalog, movements: movements, images: images, tx: tx, now: now, pub: pub}
}

// NewView は商品に画像 URL を添える。トランザクションの外で呼ぶ。
func NewView(ctx context.Context, images ImageStorage, p dproduct.Product) (View, error) {
	key, ok := p.Image.Key()
	if !ok {
		return View{Product: p}, nil
	}
	url, err := images.URL(ctx, key)
	if err != nil {
		return View{}, err
	}
	return View{Product: p, imageURL: url, hasImage: true}, nil
}

// authorize は世帯を読み、check(世帯集約の RequireXxx)で actor を判定する。
func (s *Service) authorize(ctx context.Context, hid dhousehold.ID, check func(dhousehold.Household) error) error {
	h, err := s.households.FindByID(ctx, hid)
	if err != nil {
		return err
	}
	return check(h)
}

// authorizeLocked は世帯を共有ロックして読み、check で actor を判定する。トランザクション内で呼ぶ。
// 並行する役割の変更・除外が終わるのを待つので、変更前の権限で更新が通らない。
func (s *Service) authorizeLocked(ctx context.Context, hid dhousehold.ID, check func(dhousehold.Household) error) error {
	h, err := s.households.FindByIDForShare(ctx, hid)
	if err != nil {
		return err
	}
	return check(h)
}

// List は世帯の指定した状態の商品を作成順に返す。世帯のメンバーなら誰でも見られる。
func (s *Service) List(ctx context.Context, actor dresident.ID, hid dhousehold.ID, status dproduct.Status) ([]View, error) {
	err := s.authorize(ctx, hid, func(h dhousehold.Household) error { return h.RequireMember(actor) })
	if err != nil {
		return nil, err
	}
	ps, err := s.products.ListByHousehold(ctx, hid, status)
	if err != nil {
		return nil, err
	}
	out := make([]View, 0, len(ps))
	for _, p := range ps {
		v, err := NewView(ctx, s.images, p)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}

// create は在庫を編集できる actor として build で商品を作り、登録する。
// 初期在庫があれば、同じトランザクションで補充として記録する。
func (s *Service) create(ctx context.Context, actor dresident.ID, hid dhousehold.ID, initial dstock.InitialQuantity, build func(ctx context.Context) (dproduct.Product, error)) (View, error) {
	var p dproduct.Product
	replenishment, stocked := initial.Replenishment(s.now(), actor)
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		err := s.authorizeLocked(ctx, hid, func(h dhousehold.Household) error { return h.RequireCanEditStock(actor) })
		if err != nil {
			return err
		}
		p, err = build(ctx)
		if err != nil {
			return err
		}
		if err := s.products.Create(ctx, p); err != nil {
			return err
		}
		if !stocked {
			return nil
		}
		_, err = s.movements.Append(ctx, p.ID, replenishment)
		return err
	})
	if err != nil {
		return View{}, err
	}
	s.pub.Publish(app.ProductChanged{Household: p.HouseholdID, Product: p.ID})
	if stocked {
		s.pub.Publish(app.StockChanged{Household: p.HouseholdID, Product: p.ID})
	}
	return NewView(ctx, s.images, p)
}

// Adopt はカタログ商品を世帯の商品として採用する。初期在庫があれば補充として記録する。
func (s *Service) Adopt(ctx context.Context, actor dresident.ID, hid dhousehold.ID, item dcatalog.ItemID, name dproduct.Name, unit dproduct.Unit, minimum dproduct.MinimumStock, initial dstock.InitialQuantity) (View, error) {
	return s.create(ctx, actor, hid, initial, func(ctx context.Context) (dproduct.Product, error) {
		it, err := s.catalog.FindByID(ctx, item)
		if err != nil {
			return dproduct.Product{}, err
		}
		return dproduct.Adopt(hid, it, name, unit, minimum), nil
	})
}

// AddCustom はカタログに依らず独自の商品を追加する。初期在庫があれば補充として記録する。
func (s *Service) AddCustom(ctx context.Context, actor dresident.ID, hid dhousehold.ID, name dproduct.Name, bc barcode.Barcode, unit dproduct.Unit, minimum dproduct.MinimumStock, initial dstock.InitialQuantity) (View, error) {
	return s.create(ctx, actor, hid, initial, func(context.Context) (dproduct.Product, error) {
		return dproduct.AddCustom(hid, name, bc, unit, minimum), nil
	})
}

// requireMasterManager は商品が属する世帯で actor がマスタを管理できることを確認する。
func (s *Service) requireMasterManager(ctx context.Context, actor dresident.ID, p dproduct.Product) error {
	return s.authorize(ctx, p.HouseholdID, func(h dhousehold.Household) error { return h.RequireCanManageMaster(actor) })
}

// update は商品と世帯をロックして読み、認可のうえ fn で更新した結果を保存して返す。
func (s *Service) update(ctx context.Context, actor dresident.ID, pid dproduct.ID, fn func(dproduct.Product) dproduct.Product) (View, error) {
	var updated dproduct.Product
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		current, err := s.products.FindByIDForUpdate(ctx, pid)
		if err != nil {
			return err
		}
		err = s.authorizeLocked(ctx, current.HouseholdID, func(h dhousehold.Household) error { return h.RequireCanManageMaster(actor) })
		if err != nil {
			return err
		}
		updated = fn(current)
		return s.products.Save(ctx, updated)
	})
	if err != nil {
		return View{}, err
	}
	s.pub.Publish(app.ProductChanged{Household: updated.HouseholdID, Product: updated.ID})
	return NewView(ctx, s.images, updated)
}

// ChangeSettings は商品の名前・JAN・単位・最低在庫を変える。世帯内の JAN 重複は保存時に domain.ErrConflict になる。
func (s *Service) ChangeSettings(ctx context.Context, actor dresident.ID, pid dproduct.ID, name dproduct.Name, bc barcode.Barcode, unit dproduct.Unit, minimum dproduct.MinimumStock) (View, error) {
	return s.update(ctx, actor, pid, func(p dproduct.Product) dproduct.Product {
		return p.ChangeSettings(name, bc, unit, minimum)
	})
}

// UploadImage は画像を保存して商品に紐づける。権限の無い人にストレージを使わせないよう、保存の前に認可する。
func (s *Service) UploadImage(ctx context.Context, actor dresident.ID, pid dproduct.ID, raw io.Reader) (View, error) {
	p, err := s.products.FindByID(ctx, pid)
	if err != nil {
		return View{}, err
	}
	if err := s.requireMasterManager(ctx, actor, p); err != nil {
		return View{}, err
	}
	key, err := s.images.Store(ctx, raw)
	if err != nil {
		return View{}, err
	}
	return s.update(ctx, actor, pid, func(p dproduct.Product) dproduct.Product {
		return p.ChangeImage(key)
	})
}

func (s *Service) RemoveImage(ctx context.Context, actor dresident.ID, pid dproduct.ID) (View, error) {
	return s.update(ctx, actor, pid, func(p dproduct.Product) dproduct.Product {
		return p.RemoveImage()
	})
}
