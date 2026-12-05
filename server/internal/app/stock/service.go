package stock

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
)

// StockView は在庫一覧の 1 行。商品(画像 URL 付き)と数量・状態・不足数・予測を持つ。
type StockView struct {
	Stock    dstock.Stock
	Product  appproduct.View
	Quantity dstock.NetQuantity
	Status   dstock.Status
	Wanted   dstock.Wanted
	Need     dstock.Need
	Shortage dstock.Shortage

	forecast    dstock.ForecastDays
	hasForecast bool
}

// Forecast は一覧を作った時点で評価した予測日数。予測できるときだけ ok が true になる。
func (v StockView) Forecast() (dstock.ForecastDays, bool) {
	return v.forecast, v.hasForecast
}

// HistoryRow は変動履歴の 1 行(補充か消費)。訂正は Corrected に畳み込む。
type HistoryRow struct {
	ID         dstock.MovementID
	Kind       dstock.Kind
	Quantity   dstock.Quantity
	Effective  dstock.Quantity
	OccurredAt time.Time
	Actor      dresident.Resident
	Note       dstock.Note

	corrected dstock.Quantity
	reason    dstock.Reason
	isCorr    bool
}

// Corrected は訂正されているときだけ、訂正後の数量と理由を返し ok が true になる。
func (r HistoryRow) Corrected() (dstock.Quantity, dstock.Reason, bool) {
	return r.corrected, r.reason, r.isCorr
}

type Service struct {
	products   appproduct.Repository
	movements  MovementRepository
	wanted     WantedRepository
	households apphousehold.Repository
	residents  appresident.Repository
	images     appproduct.ImageStorage
	tx         app.TxRunner
	now        func() time.Time
	pub        app.Publisher
}

func NewService(products appproduct.Repository, movements MovementRepository, wanted WantedRepository, households apphousehold.Repository, residents appresident.Repository, images appproduct.ImageStorage, tx app.TxRunner, now func() time.Time, pub app.Publisher) *Service {
	return &Service{products: products, movements: movements, wanted: wanted, households: households, residents: residents, images: images, tx: tx, now: now, pub: pub}
}

// authorize は世帯を読み、check(世帯集約の RequireXxx)で actor を判定する。
func (s *Service) authorize(ctx context.Context, hid dhousehold.ID, check func(dhousehold.Household) error) error {
	h, err := s.households.FindByID(ctx, hid)
	if err != nil {
		return err
	}
	return check(h)
}

// List は世帯の採用中の商品の在庫を作成順に返す。世帯のメンバーなら誰でも見られる。
func (s *Service) List(ctx context.Context, actor dresident.ID, hid dhousehold.ID) ([]StockView, error) {
	err := s.authorize(ctx, hid, func(h dhousehold.Household) error { return h.RequireMember(actor) })
	if err != nil {
		return nil, err
	}
	ps, err := s.products.ListByHousehold(ctx, hid, dproduct.StatusActive)
	if err != nil {
		return nil, err
	}
	pids := make([]dproduct.ID, len(ps))
	for i, p := range ps {
		pids[i] = p.ID
	}
	byProduct, err := s.movements.ListByProducts(ctx, pids)
	if err != nil {
		return nil, err
	}
	wanteds, err := s.wanted.ListWanted(ctx, hid)
	if err != nil {
		return nil, err
	}
	asOf := s.now()
	out := make([]StockView, 0, len(ps))
	for _, p := range ps {
		v, err := appproduct.NewView(ctx, s.images, p)
		if err != nil {
			return nil, err
		}
		// 変動の無い商品はキーが無く、ゼロ値(変動 0 件)になる。
		st := dstock.Stock{Product: p, Movements: byProduct[p.ID]}
		forecast, ok := st.Forecast(asOf)
		status := st.Status()
		// 希望の無い商品はキーが無く、ゼロ値(NotWanted)になる。
		w := wanteds[p.ID]
		out = append(out, StockView{
			Stock:       st,
			Product:     v,
			Quantity:    st.Quantity(),
			Status:      status,
			Wanted:      w,
			Need:        dstock.JudgeNeed(status, w),
			Shortage:    st.Shortage(),
			forecast:    forecast,
			hasForecast: ok,
		})
	}
	return out, nil
}

// History は商品の補充・消費を新しい順(発生時刻降順、同時刻は ID 降順)に返す。世帯のメンバーなら誰でも見られる。
func (s *Service) History(ctx context.Context, actor dresident.ID, pid dproduct.ID) ([]HistoryRow, error) {
	p, err := s.products.FindByID(ctx, pid)
	if err != nil {
		return nil, err
	}
	err = s.authorize(ctx, p.HouseholdID, func(h dhousehold.Household) error { return h.RequireMember(actor) })
	if err != nil {
		return nil, err
	}
	ms, err := s.movements.ListByProduct(ctx, pid)
	if err != nil {
		return nil, err
	}
	rows, err := s.historyRows(ctx, ms.Entries())
	if err != nil {
		return nil, err
	}
	return rows, nil
}

// historyRows は変動の実行者を 1 回でまとめて引き、新しい順(発生時刻降順、同時刻は ID 降順)の行にする。
func (s *Service) historyRows(ctx context.Context, entries []dstock.Entry) ([]HistoryRow, error) {
	ids := make([]dresident.ID, len(entries))
	for i, e := range entries {
		ids[i] = e.Base().Actor()
	}
	rs, err := s.residents.ListByIDs(ctx, ids)
	if err != nil {
		// 変動の実行者が居ないのはデータ破損。404 にしないよう %w で包まない。
		return nil, fmt.Errorf("resolve actors: %v", err)
	}
	actors := make(map[dresident.ID]dresident.Resident, len(rs))
	for _, r := range rs {
		actors[r.ID] = r
	}

	rows := make([]HistoryRow, 0, len(entries))
	for _, e := range entries {
		m := e.Base()
		id, ok := m.ID()
		if !ok {
			return nil, fmt.Errorf("movement without id in history")
		}
		corrected, reason, isCorr := e.Corrected()
		rows = append(rows, HistoryRow{
			ID:         id,
			Kind:       m.Kind(),
			Quantity:   m.Quantity(),
			Effective:  e.EffectiveQuantity(),
			OccurredAt: m.OccurredAt(),
			Actor:      actors[m.Actor()],
			Note:       m.Note(),
			corrected:  corrected,
			reason:     reason,
			isCorr:     isCorr,
		})
	}
	slices.SortFunc(rows, func(a, b HistoryRow) int {
		if c := b.OccurredAt.Compare(a.OccurredAt); c != 0 {
			return c
		}
		return cmp.Compare(b.ID.Int64(), a.ID.Int64())
	})
	return rows, nil
}

// ActivityRow は世帯の活動履歴の 1 行。変動の行に、その商品を添える。
type ActivityRow struct {
	HistoryRow
	Product dproduct.Product
}

// Activity は世帯の採用中の商品の補充・消費を新しい順に返す。世帯のメンバーなら誰でも見られる。
func (s *Service) Activity(ctx context.Context, actor dresident.ID, hid dhousehold.ID) ([]ActivityRow, error) {
	err := s.authorize(ctx, hid, func(h dhousehold.Household) error { return h.RequireMember(actor) })
	if err != nil {
		return nil, err
	}
	ps, err := s.products.ListByHousehold(ctx, hid, dproduct.StatusActive)
	if err != nil {
		return nil, err
	}
	pids := make([]dproduct.ID, len(ps))
	for i, p := range ps {
		pids[i] = p.ID
	}
	byProduct, err := s.movements.ListByProducts(ctx, pids)
	if err != nil {
		return nil, err
	}
	var entries []dstock.Entry
	productOf := map[dstock.MovementID]dproduct.Product{}
	for _, p := range ps {
		for _, e := range byProduct[p.ID].Entries() {
			id, ok := e.Base().ID()
			if !ok {
				return nil, fmt.Errorf("movement without id in activity")
			}
			productOf[id] = p
			entries = append(entries, e)
		}
	}
	rows, err := s.historyRows(ctx, entries)
	if err != nil {
		return nil, err
	}
	out := make([]ActivityRow, len(rows))
	for i, r := range rows {
		out[i] = ActivityRow{HistoryRow: r, Product: productOf[r.ID]}
	}
	return out, nil
}

// lockStock は商品行をロックし、世帯行を共有ロックして(並行する役割の変更・除外とすれ違わないように)読み、認可のうえ変動と合わせた在庫集約を返す。トランザクション内で呼ぶ。
func (s *Service) lockStock(ctx context.Context, pid dproduct.ID, check func(dhousehold.Household) error) (dstock.Stock, error) {
	p, err := s.products.FindByIDForUpdate(ctx, pid)
	if err != nil {
		return dstock.Stock{}, err
	}
	h, err := s.households.FindByIDForShare(ctx, p.HouseholdID)
	if err != nil {
		return dstock.Stock{}, err
	}
	if err := check(h); err != nil {
		return dstock.Stock{}, err
	}
	ms, err := s.movements.ListByProduct(ctx, pid)
	if err != nil {
		return dstock.Stock{}, err
	}
	return dstock.Stock{Product: p, Movements: ms}, nil
}

// record は在庫を編集できる actor として fn で変動を作り、追記し、コミット後に StockChanged を発行する。
func (s *Service) record(ctx context.Context, actor dresident.ID, pid dproduct.ID, fn func(dstock.Stock) (dstock.Movement, error), after ...func(ctx context.Context) error) error {
	var hid dhousehold.ID
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		st, err := s.lockStock(ctx, pid, func(h dhousehold.Household) error { return h.RequireCanEditStock(actor) })
		if err != nil {
			return err
		}
		hid = st.Product.HouseholdID
		m, err := fn(st)
		if err != nil {
			return err
		}
		if _, err := s.movements.Append(ctx, pid, m); err != nil {
			return err
		}
		for _, f := range after {
			if err := f(ctx); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	s.pub.Publish(app.StockChanged{Household: hid, Product: pid})
	return nil
}

// Replenish は補充を記録し、同じトランザクションで手動希望を外す。
func (s *Service) Replenish(ctx context.Context, actor dresident.ID, pid dproduct.ID, q dstock.Quantity, at time.Time, note dstock.Note) error {
	return s.record(ctx, actor, pid, func(st dstock.Stock) (dstock.Movement, error) {
		_, m, err := st.Replenish(q, at, actor, note)
		return m, err
	}, func(ctx context.Context) error {
		return s.wanted.Set(ctx, pid, dstock.NotWanted)
	})
}

func (s *Service) Consume(ctx context.Context, actor dresident.ID, pid dproduct.ID, q dstock.Quantity, at time.Time, note dstock.Note) error {
	return s.record(ctx, actor, pid, func(st dstock.Stock) (dstock.Movement, error) {
		_, m, err := st.Consume(q, at, actor, note)
		return m, err
	})
}

// Correct は補充か消費 target の数量を q に訂正する。発生時刻はサーバの現在時刻。
func (s *Service) Correct(ctx context.Context, actor dresident.ID, target dstock.MovementID, q dstock.Quantity, reason dstock.Reason) error {
	pid, err := s.movements.ProductOf(ctx, target)
	if err != nil {
		return err
	}
	return s.record(ctx, actor, pid, func(st dstock.Stock) (dstock.Movement, error) {
		_, m, err := st.Correct(target, q, s.now(), actor, reason)
		return m, err
	})
}

// changeStatus はマスタを管理できる actor として fn で商品の状態を変え、保存する。
func (s *Service) changeStatus(ctx context.Context, actor dresident.ID, pid dproduct.ID, fn func(dstock.Stock) (dstock.Stock, error)) error {
	var hid dhousehold.ID
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		st, err := s.lockStock(ctx, pid, func(h dhousehold.Household) error { return h.RequireCanManageMaster(actor) })
		if err != nil {
			return err
		}
		hid = st.Product.HouseholdID
		next, err := fn(st)
		if err != nil {
			return err
		}
		if err := s.products.Save(ctx, next.Product); err != nil {
			return err
		}
		// 復元で希望が蘇らないよう、アーカイブのときに外す(復元でも外すだけなので害はない)。
		return s.wanted.Set(ctx, pid, dstock.NotWanted)
	})
	if err != nil {
		return err
	}
	s.pub.Publish(app.ProductChanged{Household: hid, Product: pid})
	return nil
}

// SetWanted は商品の手動希望を設定する。アーカイブ済みへの希望は ErrConflict(外すのは通す)。
func (s *Service) SetWanted(ctx context.Context, actor dresident.ID, pid dproduct.ID, w dstock.Wanted) error {
	var hid dhousehold.ID
	err := s.tx.InTx(ctx, func(ctx context.Context) error {
		st, err := s.lockStock(ctx, pid, func(h dhousehold.Household) error { return h.RequireCanEditStock(actor) })
		if err != nil {
			return err
		}
		hid = st.Product.HouseholdID
		if w.IsWanted() && st.Product.Status.IsArchived() {
			return fmt.Errorf("%w: archived product cannot be wanted", domain.ErrConflict)
		}
		return s.wanted.Set(ctx, pid, w)
	})
	if err != nil {
		return err
	}
	s.pub.Publish(app.StockChanged{Household: hid, Product: pid})
	return nil
}

// Archive は在庫がちょうど 0 の商品をアーカイブする。
func (s *Service) Archive(ctx context.Context, actor dresident.ID, pid dproduct.ID) error {
	return s.changeStatus(ctx, actor, pid, dstock.Stock.Archive)
}

func (s *Service) Unarchive(ctx context.Context, actor dresident.ID, pid dproduct.ID) error {
	return s.changeStatus(ctx, actor, pid, func(st dstock.Stock) (dstock.Stock, error) {
		return st.Unarchive(), nil
	})
}
