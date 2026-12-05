// Package config は環境変数からサーバの設定を読み込む。
package config

import "fmt"

const (
	defaultPort        = "8090"
	defaultDatabaseURL = "postgres://mindstock:mindstock@localhost:5432/mindstock?sslmode=disable"
	baseScope          = "openid profile offline_access"

	defaultStorageEndpoint  = "http://localhost:3900"
	defaultStorageRegion    = "garage"
	defaultStorageBucket    = "mindstock-images"
	defaultStorageAccessKey = "GKdeadbeefdeadbeefdeadbeef"
	defaultStorageSecretKey = "deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"

	defaultEventBusURL = "nats://localhost:4222"
)

type Config struct {
	Port        string
	DatabaseURL string
	Auth        AuthConfig
	Storage     StorageConfig
	// EventBusURL は Pod 間でイベントを運ぶメッセージ基盤の URL。スキームで実装を選ぶ。
	EventBusURL string
	// YahooClientID は Yahoo!ショッピング 商品検索 API の Client ID。空なら JAN の外部照会をしない。
	YahooClientID string
}

// StorageConfig は S3 互換ストレージ(Garage 等)への接続設定。
type StorageConfig struct {
	Endpoint  string
	Region    string
	Bucket    string
	AccessKey string
	SecretKey string
}

type AuthConfig struct {
	Issuer                string
	Audience              string
	JWKSURL               string
	ClientID              string
	ProjectID             string
	RedirectURI           string
	PostLogoutRedirectURI string
}

// Load は環境変数(getenv 経由)から設定を読み込む。
// AUTH_ISSUER / AUTH_AUDIENCE / AUTH_JWKS_URL / AUTH_CLIENT_ID / AUTH_REDIRECT_URI は必須。
func Load(getenv func(string) string) (Config, error) {
	auth := AuthConfig{
		Issuer:                getenv("AUTH_ISSUER"),
		Audience:              getenv("AUTH_AUDIENCE"),
		JWKSURL:               getenv("AUTH_JWKS_URL"),
		ClientID:              getenv("AUTH_CLIENT_ID"),
		ProjectID:             getenv("AUTH_PROJECT_ID"),
		RedirectURI:           getenv("AUTH_REDIRECT_URI"),
		PostLogoutRedirectURI: getenv("AUTH_POST_LOGOUT_REDIRECT_URI"),
	}

	required := []struct {
		name  string
		value string
	}{
		{"AUTH_ISSUER", auth.Issuer},
		{"AUTH_AUDIENCE", auth.Audience},
		{"AUTH_JWKS_URL", auth.JWKSURL},
		{"AUTH_CLIENT_ID", auth.ClientID},
		{"AUTH_REDIRECT_URI", auth.RedirectURI},
	}
	for _, r := range required {
		if r.value == "" {
			return Config{}, fmt.Errorf("%s is not set (did you run 'mise run up' to generate .env.zitadel?)", r.name)
		}
	}

	cfg := Config{
		Port:        valueOrDefault(getenv("PORT"), defaultPort),
		DatabaseURL: valueOrDefault(getenv("DATABASE_URL"), defaultDatabaseURL),
		Auth:        auth,
		Storage: StorageConfig{
			Endpoint:  valueOrDefault(getenv("STORAGE_ENDPOINT"), defaultStorageEndpoint),
			Region:    valueOrDefault(getenv("STORAGE_REGION"), defaultStorageRegion),
			Bucket:    valueOrDefault(getenv("STORAGE_BUCKET"), defaultStorageBucket),
			AccessKey: valueOrDefault(getenv("STORAGE_ACCESS_KEY"), defaultStorageAccessKey),
			SecretKey: valueOrDefault(getenv("STORAGE_SECRET_KEY"), defaultStorageSecretKey),
		},
		EventBusURL:   valueOrDefault(getenv("EVENT_BUS_URL"), defaultEventBusURL),
		YahooClientID: getenv("YAHOO_CLIENT_ID"),
	}
	return cfg, nil
}

// Scope は OIDC の scope を返す。ProjectID が空でなければ project の aud scope を末尾に足す。
func (a AuthConfig) Scope() string {
	if a.ProjectID == "" {
		return baseScope
	}
	return baseScope + " urn:zitadel:iam:org:project:id:" + a.ProjectID + ":aud"
}

func valueOrDefault(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}
