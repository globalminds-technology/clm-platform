package config

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

type Config struct {
	ListenAddr        string        // HUB_LISTEN_ADDR, default :8443
	DatabaseURL       string        // HUB_DATABASE_URL (unprivileged app role; RLS applies)
	TLSCertFile       string        // HUB_TLS_CERT_FILE: server certificate
	TLSKeyFile        string        // HUB_TLS_KEY_FILE
	CACertFile        string        // HUB_CA_CERT_FILE: substation issuing CA
	CAKeyFile         string        // HUB_CA_KEY_FILE
	SigningKeyFile    string        // HUB_JOB_SIGNING_KEY_FILE: Ed25519 PKCS#8 PEM
	ClientCertTTL     time.Duration // HUB_CLIENT_CERT_TTL_DAYS, default 30
	MaxJobsPerPoll    int           // HUB_MAX_JOBS_PER_POLL, default 100
	DefaultPollSecond int           // fallback when the gateway row has none
}

func Load() (*Config, error) {
	c := &Config{
		ListenAddr:        env("HUB_LISTEN_ADDR", ":8443"),
		DatabaseURL:       os.Getenv("HUB_DATABASE_URL"),
		TLSCertFile:       os.Getenv("HUB_TLS_CERT_FILE"),
		TLSKeyFile:        os.Getenv("HUB_TLS_KEY_FILE"),
		CACertFile:        os.Getenv("HUB_CA_CERT_FILE"),
		CAKeyFile:         os.Getenv("HUB_CA_KEY_FILE"),
		SigningKeyFile:    os.Getenv("HUB_JOB_SIGNING_KEY_FILE"),
		ClientCertTTL:     time.Duration(envInt("HUB_CLIENT_CERT_TTL_DAYS", 30)) * 24 * time.Hour,
		MaxJobsPerPoll:    envInt("HUB_MAX_JOBS_PER_POLL", 100),
		DefaultPollSecond: 300,
	}
	for name, v := range map[string]string{
		"HUB_DATABASE_URL": c.DatabaseURL, "HUB_TLS_CERT_FILE": c.TLSCertFile, "HUB_TLS_KEY_FILE": c.TLSKeyFile,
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
