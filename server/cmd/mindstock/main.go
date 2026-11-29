package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	appcatalog "github.com/bright-room/mindstock/server/internal/app/catalog"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/config"
	"github.com/bright-room/mindstock/server/internal/events"
	httpapi "github.com/bright-room/mindstock/server/internal/http"
	"github.com/bright-room/mindstock/server/internal/infra/auth"
	"github.com/bright-room/mindstock/server/internal/infra/db"
	"github.com/bright-room/mindstock/server/internal/infra/storage"
	"github.com/bright-room/mindstock/server/web"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	gin.SetMode(gin.ReleaseMode)
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}

	// プロセス寿命の ctx。JWKS のバックグラウンド更新もこれに従う。
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	gdb, err := db.Open(cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("open db: %w", err)
	}
	verifier, err := auth.NewVerifier(ctx, cfg.Auth.JWKSURL, cfg.Auth.Issuer, cfg.Auth.Audience)
	if err != nil {
		return fmt.Errorf("create verifier: %w", err)
	}

	images, err := storage.NewS3(ctx, cfg.Storage)
	if err != nil {
		return fmt.Errorf("create storage: %w", err)
	}

	tx := db.Tx{DB: gdb}
	broker := events.NewBroker()
	householdRepo := db.NewHouseholdRepository(gdb)
	catalogRepo := db.NewCatalogRepository(gdb)
	residentRepo := db.NewResidentRepository(gdb)
	residents := appresident.NewService(residentRepo, householdRepo, tx, broker)
	households := apphousehold.NewService(householdRepo, db.NewInvitationRepository(gdb), tx, broker)
	catalog := appcatalog.NewService(catalogRepo)
	productRepo := db.NewProductRepository(gdb)
	products := appproduct.NewService(productRepo, householdRepo, catalogRepo, images, tx, broker)
	stock := appstock.NewService(productRepo, db.NewMovementRepository(gdb), db.NewWantedRepository(gdb), householdRepo, residentRepo, images, tx, time.Now, broker)
	router := httpapi.NewRouter(httpapi.RouterDeps{
		API:  httpapi.NewHandler(residents, households, catalog, products, stock),
		Auth: httpapi.Authenticate(verifier, residents),
		SPA:  web.FS(),
		// multipart の境界やヘッダの分だけ余裕を持たせる。画像そのものの上限はストレージ側で判定する。
		ImageUploadLimit: storage.MaxUploadBytes + 64<<10,
		// 接続維持のコメント行を 25 秒ごとに送る。
		Events: httpapi.NewEventsHandler(households, broker, 25*time.Second),
		PublicConfig: httpapi.PublicConfig{
			Issuer:                cfg.Auth.Issuer,
			ClientID:              cfg.Auth.ClientID,
			RedirectURI:           cfg.Auth.RedirectURI,
			PostLogoutRedirectURI: cfg.Auth.PostLogoutRedirectURI,
			Scope:                 cfg.Auth.Scope(),
		},
	})

	srv := &http.Server{Addr: ":" + cfg.Port, Handler: router, ReadHeaderTimeout: 10 * time.Second}
	// Shutdown は接続が終わるのを待つので、ブローカーを閉じて SSE のストリームを終わらせる。
	srv.RegisterOnShutdown(broker.Shutdown)
	errCh := make(chan error, 1)
	go func() {
		slog.Info("listening", "addr", srv.Addr)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}

	slog.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("shutdown: %w", err)
	}
	return nil
}
