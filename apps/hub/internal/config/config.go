package config

import (
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	ListenAddr        string        // HUB_LISTEN_ADDR, default :8443
	DatabaseURL       string        // DATABASE_URL, the same address the backend uses (HUB_DATABASE_URL still read)
	AppRole           string        // POSTGRES_APP_USER, default clm_app: every transaction runs as it (RLS applies)
	TLSCertFile       string        // HUB_TLS_CERT_FILE: server certificate
	TLSKeyFile        string        // HUB_TLS_KEY_FILE
	CACertFile        string        // HUB_CA_CERT_FILE: substation issuing CA
	CAKeyFile         string        // HUB_CA_KEY_FILE
	SigningKeyFile    string        // HUB_JOB_SIGNING_KEY_FILE: Ed25519 PKCS#8 PEM
	ClientCertTTL     time.Duration // HUB_CLIENT_CERT_TTL_DAYS, default 30
	MaxJobsPerPoll    int           // HUB_MAX_JOBS_PER_POLL, default 100
	DefaultPollSecond int           // fallback when the gateway row has none

	// Owned main gateways. Empty MainGatewayID = the shared hub, which serves only
	// substations without a main gateway; set, it serves only its own substations.
	MainGatewayID string // HUB_MAIN_GATEWAY_ID
	SetupToken    string // HUB_SETUP_TOKEN: one-time token an on-prem hub registers with
	APIURL        string // CERTFLOW_API_URL, e.g. https://api.certflow.example/api/v1
	PublicURL     string // HUB_PUBLIC_URL: where substations reach this hub
}

var roleRe = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,62}$`)

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func Load() (*Config, error) {
	c := &Config{
		ListenAddr:        env("HUB_LISTEN_ADDR", ":8443"),
		DatabaseURL:       env("DATABASE_URL", os.Getenv("HUB_DATABASE_URL")),
		AppRole:           env("POSTGRES_APP_USER", "clm_app"),
		TLSCertFile:       os.Getenv("HUB_TLS_CERT_FILE"),
		TLSKeyFile:        os.Getenv("HUB_TLS_KEY_FILE"),
		CACertFile:        os.Getenv("HUB_CA_CERT_FILE"),
		CAKeyFile:         os.Getenv("HUB_CA_KEY_FILE"),
		SigningKeyFile:    os.Getenv("HUB_JOB_SIGNING_KEY_FILE"),
		ClientCertTTL:     time.Duration(envInt("HUB_CLIENT_CERT_TTL_DAYS", 30)) * 24 * time.Hour,
		MaxJobsPerPoll:    envInt("HUB_MAX_JOBS_PER_POLL", 100),
		DefaultPollSecond: 300,
		MainGatewayID:     strings.TrimSpace(os.Getenv("HUB_MAIN_GATEWAY_ID")),
		SetupToken:        strings.TrimSpace(os.Getenv("HUB_SETUP_TOKEN")),
		APIURL:            strings.TrimRight(strings.TrimSpace(os.Getenv("CERTFLOW_API_URL")), "/"),
		PublicURL:         strings.TrimSpace(os.Getenv("HUB_PUBLIC_URL")),
	}
	if c.MainGatewayID != "" && !uuidRe.MatchString(c.MainGatewayID) {
		return nil, fmt.Errorf("HUB_MAIN_GATEWAY_ID must be a UUID")
	}
	if !roleRe.MatchString(c.AppRole) {
		return nil, fmt.Errorf("POSTGRES_APP_USER is not a valid role name")
	}
	if c.SetupToken != "" && (c.MainGatewayID == "" || c.APIURL == "" || !strings.HasPrefix(c.PublicURL, "https://")) {
		return nil, fmt.Errorf("HUB_SETUP_TOKEN needs HUB_MAIN_GATEWAY_ID, CERTFLOW_API_URL and an https:// HUB_PUBLIC_URL")
	}
	for name, v := range map[string]string{
		"DATABASE_URL": c.DatabaseURL, "HUB_TLS_CERT_FILE": c.TLSCertFile, "HUB_TLS_KEY_FILE": c.TLSKeyFile,
		"HUB_CA_CERT_FILE": c.CACertFile, "HUB_CA_KEY_FILE": c.CAKeyFile, "HUB_JOB_SIGNING_KEY_FILE": c.SigningKeyFile,
	} {
		if v == "" {
			return nil, fmt.Errorf("%s is required", name)
		}
	}
	return c, nil
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil && v > 0 {
		return v
	}
	return def
}
