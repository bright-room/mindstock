package product_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app/apptest"
	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/db/dbtest"
)

// 役割の変更が世帯をロックしている間の商品の追加は、変更のコミットを待ってから新しい役割で判定される。
func TestAddCustomWaitsForConcurrentRoleChange(t *testing.T) {
	ctx := context.Background()
	gdb := dbtest.New(t)
	residents := db.NewResidentRepository(gdb)
	households := db.NewHouseholdRepository(gdb)
	owner, member := newResident(t, "owner"), newResident(t, "member")
	if err := residents.Create(ctx, owner); err != nil {
		t.Fatal(err)
	}
	if err := residents.Create(ctx, member); err != nil {
		t.Fatal(err)
	}
	hn, err := dhousehold.NewName("我が家")
	if err != nil {
		t.Fatal(err)
	}
	h := dhousehold.Create(hn, owner).Join(member, dhousehold.RoleMember)
	if err := households.Create(ctx, h); err != nil {
		t.Fatal(err)
	}
	svc := appproduct.NewService(db.NewProductRepository(gdb), households, db.NewCatalogRepository(gdb), producttest.NewImages(), db.Tx{DB: gdb}, &apptest.Recorder{})

	name, err := dproduct.NewName("牛乳")
	if err != nil {
		t.Fatal(err)
	}
	unit, err := dproduct.NewUnit("本")
	if err != nil {
		t.Fatal(err)
	}
	minimum, err := dproduct.NewMinimumStock(0)
	if err != nil {
		t.Fatal(err)
	}

	locked := make(chan struct{})
	demoted := make(chan error, 1)
	go func() {
		demoted <- db.Tx{DB: gdb}.InTx(ctx, func(ctx context.Context) error {
			cur, err := households.FindByIDForUpdate(ctx, h.ID)
			if err != nil {
				return err
			}
			close(locked)
			time.Sleep(300 * time.Millisecond) // 追加が世帯のロック待ちに入る時間
			next, err := cur.ChangeRole(owner.ID, member.ID, dhousehold.RoleViewer)
			if err != nil {
				return err
			}
			return households.Save(ctx, next)
		})
	}()
	<-locked
	_, err = svc.AddCustom(ctx, member.ID, h.ID, name, barcode.Unlinked(), unit, minimum)
	if err := <-demoted; err != nil {
		t.Fatalf("demote: %v", err)
	}
	if !errors.Is(err, domain.ErrForbidden) {
		t.Errorf("AddCustom err = %v, want ErrForbidden (judged by the role before the change)", err)
	}
}
