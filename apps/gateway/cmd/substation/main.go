// clm-substation: the CLM agent installed in customer networks. It only makes
// outbound mTLS calls to the hub; it opens no listening ports.
//
// First start:   CLM_HUB_URL=https://hub.example.com CLM_ENROLL_TOKEN=clm_enroll_... clm-substation
// Afterwards:    clm-substation   (identity is stored under CLM_STATE_DIR, default /var/lib/clm-substation)
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/clm-platform/gateway/internal/agent"
	"github.com/clm-platform/gateway/internal/config"
	"github.com/clm-platform/gateway/internal/executor"
	"github.com/clm-platform/gateway/internal/keystore"
)

var version = "2.0.0"

func main() {
	if len(os.Args) > 1 && (os.Args[1] == "version" || os.Args[1] == "--version") {
		fmt.Println(version)
		return
	}
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("substation stopped", "err", err.Error())
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(cfg.StateDir, 0o700); err != nil {
		return err
	}
	keys, err := keystore.Open(cfg.StateDir)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	a := &agent.Agent{Cfg: cfg, Log: log, Version: version}
	if err := a.Init(ctx, &executor.Executor{Cfg: cfg, Keys: keys, Version: version}); err != nil {
		return err
	}
	return a.Run(ctx)
}
