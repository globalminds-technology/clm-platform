// clm-hub: the substation-facing gateway service.
//
//	clm-hub                         run the server (configuration from HUB_* environment variables)
//	clm-hub dev-pki <dir> [hosts]   generate a development CA, server certificate and job signing key
package main

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/clm-platform/hub/internal/api"
	"github.com/clm-platform/hub/internal/config"
	"github.com/clm-platform/hub/internal/pki"
	"github.com/clm-platform/hub/internal/store"
)

var version = "2.0.0"

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	if len(os.Args) > 1 && os.Args[1] == "dev-pki" {
		if len(os.Args) < 3 {
			fmt.Fprintln(os.Stderr, "usage: clm-hub dev-pki <dir> [host,host...]")
			os.Exit(2)
		}
		hosts := []string{"localhost", "127.0.0.1"}
		if len(os.Args) > 3 {
			hosts = append(hosts, strings.Split(os.Args[3], ",")...)
		}
		if err := pki.GenerateDevPKI(os.Args[2], hosts); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Println("development PKI written to", os.Args[2])
		return
	}
	if err := run(log); err != nil {
		log.Error("hub stopped", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	authority, err := pki.Load(cfg.CACertFile, cfg.CAKeyFile, cfg.SigningKeyFile)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := store.Open(ctx, cfg.DatabaseURL, cfg.AppRole, cfg.MainGatewayID)
	if err != nil {
		return fmt.Errorf("database: %w", err)
	}
	defer st.Close()

	serverCert, err := tls.LoadX509KeyPair(cfg.TLSCertFile, cfg.TLSKeyFile)
	if err != nil {
		return fmt.Errorf("server certificate: %w", err)
	}
	clientCAs := x509.NewCertPool()
	clientCAs.AddCert(authority.CACert)

	apiServer := &api.Server{
		Store: st, PKI: authority, Log: log, ClientCertTTL: cfg.ClientCertTTL, MaxJobsPerPoll: cfg.MaxJobsPerPoll,
	}
	go heartbeat(ctx, log, st, apiServer, authority, serverCert, cfg.ListenAddr, cfg.MainGatewayID)
	if cfg.SetupToken != "" {
		go registerOnPrem(ctx, log, cfg, version)
	}

	srv := &http.Server{
		Addr:    cfg.ListenAddr,
		Handler: apiServer.Routes(),
		TLSConfig: &tls.Config{
			MinVersion:   tls.VersionTLS13,
			Certificates: []tls.Certificate{serverCert},
			ClientCAs:    clientCAs,
			// Enrollment is the only call without a client certificate; every other
			// route rejects requests without a verified chain (see api.withGateway).
			ClientAuth: tls.VerifyClientCertIfGiven,
		},
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		ErrorLog:          slog.NewLogLogger(log.Handler(), slog.LevelWarn),
	}

	errCh := make(chan error, 1)
	go func() {
		log.Info("clm-hub listening", "addr", cfg.ListenAddr, "version", version)
		errCh <- srv.ListenAndServeTLS("", "")
	}()
	select {
	case err := <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		log.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	}
	return nil
}

// heartbeat publishes this hub's health to hub_instances every 30 seconds so the
// SaaS Controller can show it (a row older than 2 minutes = hub down).
func heartbeat(ctx context.Context, log *slog.Logger, st *store.Store, srv *api.Server, a *pki.Authority, serverCert tls.Certificate, addr, mainGatewayID string) {
	host, _ := os.Hostname()
	pub := a.SigningPublicKey()
	sum := sha256.Sum256(pub)
	info := store.HubInfo{
		InstanceID: host + addr, Hostname: host, ListenAddr: addr, Version: version, StartedAt: time.Now(),
		CACertExpiresAt: a.CACert.NotAfter, SigningKeyFingerprint: hex.EncodeToString(sum[:]),
		MainGatewayID: mainGatewayID,
	}
	if leaf, err := x509.ParseCertificate(serverCert.Certificate[0]); err == nil {
		info.ServerCertExpiresAt = leaf.NotAfter
	}
	beat := func() {
		c, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		if err := st.Heartbeat(c, info, srv.Stats.Snapshot()); err != nil && ctx.Err() == nil {
			log.Warn("heartbeat failed", "err", err)
		}
	}
	beat()
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			beat()
		}
	}
}
