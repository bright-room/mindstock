package stock_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app/apptest"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
	"gorm.io/gorm"
)

type pgEnv struct {
	svc      *appstock.Service
	gdb      *gorm.DB
	products *db.ProductRepository
	owner    dresident.Resident
	hid      dhousehold.ID
	pid      dproduct.ID
}

// newPGEnv は実 DB に居住者・世帯・商品を 1 つずつ作り、実リポジトリで在庫サービスを組む。
func newPGEnv(t *testing.T) pgEnv {
	t.Helper()
	ctx := context.Background()
	gdb := dbtest.New(t)
	residents := db.NewResidentRepository(gdb)
	households := db.NewHouseholdRepository(gdb)
	products := db.NewProductRepository(gdb)

	owner := newResident(t, "owner")
	if err := residents.Create(ctx, owner); err != nil {
		t.Fatal(err)
	}
	hn, err := dhousehold.NewName("我が家")
	if err != nil {
		t.Fatal(err)
	}
	h := dhousehold.Create(hn, owner)
	if err := households.Create(ctx, h); err != nil {
		t.Fatal(err)
	}
	n, err := dproduct.NewName("牛乳")
	if err != nil {
		t.Fatal(err)
	}
	u, err := dproduct.NewUnit("本")
	if err != nil {
		t.Fatal(err)
	}
	m, err := dproduct.NewMinimumStock(0)
	if err != nil {
		t.Fatal(err)
	}
	p := dproduct.AddCustom(h.ID, n, barcode.Unlinked(), u, m)
	if err := products.Create(ctx, p); err != nil {
		t.Fatal(err)
	}
	svc := appstock.NewService(products, db.NewMovementRepository(gdb), db.NewWantedRepository(gdb), households, residents, producttest.NewImages(), db.Tx{DB: gdb}, func() time.Time { return now }, &apptest.Recorder{})
	return pgEnv{svc: svc, gdb: gdb, products: products, owner: owner, hid: h.ID, pid: p.ID}
}

// race は a と b を別の goroutine で同時に走らせ、それぞれのエラーを返す。
// 両方の goroutine が起動してから一斉に開始させ、実際に競合させる。
func race(a, b func() error) (errA, errB error) {
	var ready, done sync.WaitGroup
	start := make(chan struct{})
	ready.Add(2)
	done.Add(2)
	go func() {
		defer done.Done()
		ready.Done()
		<-start
		errA = a()
	}()
	go func() {
		defer done.Done()
		ready.Done()
		<-start
		errB = b()
	}()
	ready.Wait()
	close(start)
	done.Wait()
	return errA, errB
}

func TestConcurrentConsume(t *testing.T) {
	e := newPGEnv(t)
	ctx := context.Background()
	one := qty(t, 1)
	if err := e.svc.Replenish(ctx, e.owner.ID, e.pid, one, daysAgo(1), dstock.Note{}); err != nil {
		t.Fatal(err)
	}

	consume := func() error { return e.svc.Consume(ctx, e.owner.ID, e.pid, one, now, dstock.Note{}) }
	errA, errB := race(consume, consume)

	var ok, conflict int
	for _, err := range []error{errA, errB} {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, domain.ErrConflict):
			conflict++
		default:
			t.Errorf("unexpected err = %v", err)
		}
	}
	if ok != 1 || conflict != 1 {
		t.Errorf("ok = %d, conflict = %d, want 1 and 1 (errs: %v, %v)", ok, conflict, errA, errB)
	}
	vs, err := e.svc.List(ctx, e.owner.ID, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	if len(vs) != 1 || vs[0].Quantity.Int32() != 0 {
		t.Errorf("list = %+v, want quantity 0", vs)
	}
}

func TestConcurrentArchiveAndReplenish(t *testing.T) {
	e := newPGEnv(t)
	ctx := context.Background()
	one := qty(t, 1)

	errArchive, errReplenish := race(
		func() error { return e.svc.Archive(ctx, e.owner.ID, e.pid) },
		func() error { return e.svc.Replenish(ctx, e.owner.ID, e.pid, one, now, dstock.Note{}) },
	)

	p, err := e.products.FindByID(ctx, e.pid)
	if err != nil {
		t.Fatal(err)
	}
	history, err := e.svc.History(ctx, e.owner.ID, e.pid)
	if err != nil {
		t.Fatal(err)
	}
	switch {
	case errArchive == nil:
		// archive が先: 補充は弾かれ、アーカイブ済みで変動なし。
		if !errors.Is(errReplenish, domain.ErrConflict) {
			t.Errorf("replenish err = %v, want ErrConflict", errReplenish)
		}
		if !p.Status.IsArchived() || len(history) != 0 {
			t.Errorf("status = %s, history = %+v, want archived with no movements", p.Status, history)
		}
	case errReplenish == nil:
		// replenish が先: 在庫 1 なのでアーカイブは弾かれ、採用中のまま。
		if !errors.Is(errArchive, domain.ErrConflict) {
			t.Errorf("archive err = %v, want ErrConflict", errArchive)
		}
		if p.Status.IsArchived() || len(history) != 1 {
			t.Errorf("status = %s, history = %+v, want active with 1 movement", p.Status, history)
		}
	default:
		t.Errorf("both failed: archive = %v, replenish = %v", errArchive, errReplenish)
	}
}

func TestReplenishAndSetWantedConcurrent(t *testing.T) {
	e := newPGEnv(t)
	ctx := context.Background()
	one := qty(t, 1)
	wanted := db.NewWantedRepository(e.gdb)

	var wg sync.WaitGroup
	errs := make(chan error, 40)
	for range 20 {
		wg.Add(2)
		go func() {
			defer wg.Done()
			errs <- e.svc.Replenish(ctx, e.owner.ID, e.pid, one, now, dstock.Note{})
		}()
		go func() {
			defer wg.Done()
			errs <- e.svc.SetWanted(ctx, e.owner.ID, e.pid, dstock.WantedOf(true))
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Errorf("unexpected err = %v", err)
		}
	}
	history, err := e.svc.History(ctx, e.owner.ID, e.pid)
	if err != nil {
		t.Fatal(err)
	}
	if len(history) != 20 {
		t.Errorf("history = %d rows, want 20", len(history))
	}

	// 最後に書いた方が効く。
	if err := e.svc.SetWanted(ctx, e.owner.ID, e.pid, dstock.WantedOf(true)); err != nil {
		t.Fatal(err)
	}
	if err := e.svc.Replenish(ctx, e.owner.ID, e.pid, one, now, dstock.Note{}); err != nil {
		t.Fatal(err)
	}
	got, err := wanted.ListWanted(ctx, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Errorf("after SetWanted -> Replenish: wanted = %v, want empty", got)
	}
	if err := e.svc.SetWanted(ctx, e.owner.ID, e.pid, dstock.WantedOf(true)); err != nil {
		t.Fatal(err)
	}
	got, err = wanted.ListWanted(ctx, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	if !got[e.pid].IsWanted() {
		t.Errorf("after Replenish -> SetWanted: wanted = %v, want kept", got)
	}
}

// 役割の変更が世帯をロックしている間の在庫更新は、変更のコミットを待ってから新しい役割で判定される。
func TestRecordWaitsForConcurrentRoleChange(t *testing.T) {
	e := newPGEnv(t)
	ctx := context.Background()
	households := db.NewHouseholdRepository(e.gdb)
	member := newResident(t, "member")
	if err := db.NewResidentRepository(e.gdb).Create(ctx, member); err != nil {
		t.Fatal(err)
	}
	h, err := households.FindByID(ctx, e.hid)
	if err != nil {
		t.Fatal(err)
	}
	if err := households.Save(ctx, h.Join(member, dhousehold.RoleMember)); err != nil {
		t.Fatal(err)
	}

	locked := make(chan struct{})
	demoted := make(chan error, 1)
	go func() {
		demoted <- db.Tx{DB: e.gdb}.InTx(ctx, func(ctx context.Context) error {
			cur, err := households.FindByIDForUpdate(ctx, e.hid)
			if err != nil {
				return err
			}
			close(locked)
			time.Sleep(300 * time.Millisecond) // 補充が世帯のロック待ちに入る時間
			next, err := cur.ChangeRole(e.owner.ID, member.ID, dhousehold.RoleViewer)
			if err != nil {
				return err
			}
			return households.Save(ctx, next)
		})
	}()
	<-locked
	err = e.svc.Replenish(ctx, member.ID, e.pid, qty(t, 1), now, dstock.Note{})
	if err := <-demoted; err != nil {
		t.Fatalf("demote: %v", err)
	}
	if !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("replenish err = %v, want ErrForbidden (judged by the role before the change)", err)
	}
}
