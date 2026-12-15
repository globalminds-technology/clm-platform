package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/clm-platform/hub/internal/config"
)

// registerOnPrem trades an on-prem hub's one-time setup token for ACTIVE status, telling
// CertFlow where substations reach this hub. It retries for a while: the hub may start
// before its network path to CertFlow is ready. A used or expired token is not retried.
func registerOnPrem(ctx context.Context, log *slog.Logger, cfg *config.Config, version string) {
	body, _ := json.Marshal(map[string]string{"setupToken": cfg.SetupToken, "publicUrl": cfg.PublicURL, "version": version})
	client := &http.Client{Timeout: 15 * time.Second}
	delay := 5 * time.Second
	for attempt := 1; attempt <= 20; attempt++ {
		status, err := postRegister(ctx, client, cfg.APIURL+"/ingress/main-gateways/register", body)
		switch {
		case err == nil && status == http.StatusOK:
			log.Info("main gateway registered with CertFlow", "mainGateway", cfg.MainGatewayID, "publicUrl", cfg.PublicURL)
			return
		case err == nil && (status == http.StatusUnauthorized || status == http.StatusBadRequest):
			log.Error("main gateway registration refused; issue a new setup command in the tenant portal", "status", status)
			return
		default:
			log.Warn("main gateway registration failed; retrying", "attempt", attempt, "status", status, "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
		if delay < 2*time.Minute {
			delay *= 2
		}
	}
}

func postRegister(ctx context.Context, client *http.Client, url string, body []byte) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return 0, fmt.Errorf("request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	return res.StatusCode, nil
}
