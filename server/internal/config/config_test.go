package config

import "testing"

func envOf(values map[string]string) func(string) string {
	return func(name string) string {
		return values[name]
	}
}

func requiredEnv() map[string]string {
	return map[string]string{
		"AUTH_ISSUER":       "https://auth.example.test",
		"AUTH_AUDIENCE":     "mindstock",
		"AUTH_JWKS_URL":     "https://auth.example.test/oauth/v2/keys",
		"AUTH_CLIENT_ID":    "client-id",
		"AUTH_REDIRECT_URI": "http://localhost:8080/auth/callback",
	}
}

func TestLoad_Defaults(t *testing.T) {
	cfg, err := Load(envOf(requiredEnv()))
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}
	if cfg.Port != "8090" {
		t.Errorf("Port = %q, want %q", cfg.Port, "8090")
	}
	want := "postgres://mindstock:mindstock@localhost:5432/mindstock?sslmode=disable"
	if cfg.DatabaseURL != want {
		t.Errorf("DatabaseURL = %q, want %q", cfg.DatabaseURL, want)
	}
	if cfg.EventBusURL != "nats://localhost:4222" {
		t.Errorf("EventBusURL = %q, want %q", cfg.EventBusURL, "nats://localhost:4222")
	}
}

func TestLoad_ReadsAllValues(t *testing.T) {
	values := requiredEnv()
	values["AUTH_PROJECT_ID"] = "123"
	values["AUTH_POST_LOGOUT_REDIRECT_URI"] = "http://localhost:8080/"
	values["DATABASE_URL"] = "postgres://example/db"
	values["PORT"] = "9000"
	values["EVENT_BUS_URL"] = "nats://bus.example:4222"

	cfg, err := Load(envOf(values))
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}
	if cfg.Port != "9000" {
		t.Errorf("Port = %q, want %q", cfg.Port, "9000")
	}
	if cfg.DatabaseURL != "postgres://example/db" {
		t.Errorf("DatabaseURL = %q, want %q", cfg.DatabaseURL, "postgres://example/db")
	}
	if cfg.EventBusURL != "nats://bus.example:4222" {
		t.Errorf("EventBusURL = %q", cfg.EventBusURL)
	}
	if cfg.Auth.Issuer != "https://auth.example.test" {
		t.Errorf("Issuer = %q", cfg.Auth.Issuer)
	}
	if cfg.Auth.Audience != "mindstock" {
		t.Errorf("Audience = %q", cfg.Auth.Audience)
	}
	if cfg.Auth.JWKSURL != "https://auth.example.test/oauth/v2/keys" {
		t.Errorf("JWKSURL = %q", cfg.Auth.JWKSURL)
	}
	if cfg.Auth.ClientID != "client-id" {
		t.Errorf("ClientID = %q", cfg.Auth.ClientID)
	}
	if cfg.Auth.ProjectID != "123" {
		t.Errorf("ProjectID = %q", cfg.Auth.ProjectID)
	}
	if cfg.Auth.RedirectURI != "http://localhost:8080/auth/callback" {
		t.Errorf("RedirectURI = %q", cfg.Auth.RedirectURI)
	}
	if cfg.Auth.PostLogoutRedirectURI != "http://localhost:8080/" {
		t.Errorf("PostLogoutRedirectURI = %q", cfg.Auth.PostLogoutRedirectURI)
	}
}

func TestLoad_MissingRequired(t *testing.T) {
	values := requiredEnv()
	delete(values, "AUTH_ISSUER")

	_, err := Load(envOf(values))
	if err == nil {
		t.Fatal("Load returned nil error, want error")
	}
	want := "AUTH_ISSUER is not set (did you run 'mise run up' to generate .env.zitadel?)"
	if err.Error() != want {
		t.Errorf("error = %q, want %q", err.Error(), want)
	}
}

func TestLoadStorageDefaults(t *testing.T) {
	cfg, err := Load(envOf(requiredEnv()))
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}
	want := StorageConfig{
		Endpoint:  "http://localhost:3900",
		Region:    "garage",
		Bucket:    "mindstock-images",
		AccessKey: "GKdeadbeefdeadbeefdeadbeef",
		SecretKey: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
	}
	if cfg.Storage != want {
		t.Errorf("Storage = %+v, want %+v", cfg.Storage, want)
	}
}

func TestLoadStorageOverrides(t *testing.T) {
	values := requiredEnv()
	values["STORAGE_ENDPOINT"] = "http://s3.example.test"
	values["STORAGE_REGION"] = "ap-northeast-1"
	values["STORAGE_BUCKET"] = "bucket"
	values["STORAGE_ACCESS_KEY"] = "ak"
	values["STORAGE_SECRET_KEY"] = "sk"

	cfg, err := Load(envOf(values))
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}
	want := StorageConfig{Endpoint: "http://s3.example.test", Region: "ap-northeast-1", Bucket: "bucket", AccessKey: "ak", SecretKey: "sk"}
	if cfg.Storage != want {
		t.Errorf("Storage = %+v, want %+v", cfg.Storage, want)
	}
}

func TestScope(t *testing.T) {
	tests := []struct {
		name      string
		projectID string
		want      string
	}{
		{
			name:      "without project id",
			projectID: "",
			want:      "openid profile offline_access",
		},
		{
			name:      "with project id",
			projectID: "123",
			want:      "openid profile offline_access urn:zitadel:iam:org:project:id:123:aud",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := AuthConfig{ProjectID: tt.projectID}.Scope()
			if got != tt.want {
				t.Errorf("Scope() = %q, want %q", got, tt.want)
			}
		})
	}
}
