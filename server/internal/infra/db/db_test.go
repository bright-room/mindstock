package db_test

import (
	"context"
	"sync"
	"testing"

	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/bright-room/mindstock/server/internal/infra/db"
)

// startPostgres はこのテスト専用の空の Postgres を起動して DSN を返す。
func startPostgres(t *testing.T) string {
	t.Helper()
	ctx := context.Background()
	ctr, err := tcpostgres.Run(ctx, "postgres:18-alpine",
		tcpostgres.WithDatabase("mindstock"),
		tcpostgres.WithUsername("mindstock"),
		tcpostgres.WithPassword("mindstock"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = testcontainers.TerminateContainer(ctr) })
	dsn, err := ctr.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("connection string: %v", err)
	}
	return dsn
}

// 複数 Pod が空の DB に同時に起動しても、AutoMigrate が競合してエラーにならないこと。
func TestOpen_ConcurrentMigrate(t *testing.T) {
	dsn := startPostgres(t)

	const pods = 8
	var wg sync.WaitGroup
	errs := make(chan error, pods)
	for range pods {
		wg.Go(func() {
			gdb, err := db.Open(dsn)
			if err != nil {
				errs <- err
				return
			}
			if sqlDB, err := gdb.DB(); err == nil {
				_ = sqlDB.Close()
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Errorf("Open: %v", err)
	}
}

// 商品名の上限を 60 文字から 150 文字に広げる前の DB でも、起動時の AutoMigrate で列が広がること。
func TestOpen_WidensNameColumns(t *testing.T) {
	dsn := startPostgres(t)
	gdb, err := db.Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"catalog_items", "products"} {
		if err := gdb.Exec("ALTER TABLE " + table + " ALTER COLUMN name TYPE varchar(60)").Error; err != nil {
			t.Fatal(err)
		}
	}
	if sqlDB, err := gdb.DB(); err == nil {
		_ = sqlDB.Close()
	}

	gdb, err = db.Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if sqlDB, err := gdb.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	for _, table := range []string{"catalog_items", "products"} {
		var size int
		err := gdb.Raw("SELECT character_maximum_length FROM information_schema.columns WHERE table_name = ? AND column_name = 'name'", table).Scan(&size).Error
		if err != nil {
			t.Fatal(err)
		}
		if size != 150 {
			t.Errorf("%s.name = varchar(%d), want varchar(150)", table, size)
		}
	}
}
