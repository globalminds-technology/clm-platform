// clm-substation: the CLM agent installed in customer networks. It only makes
// outbound mTLS calls to the hub; it opens no listening ports.
//
// First start:   CLM_HUB_URL=https://hub.example.com CLM_ENROLL_TOKEN=clm_enroll_... clm-substation
// Afterwards:    clm-substation   (identity is stored under CLM_STATE_DIR, default /var/lib/clm-substation,
//
//	or %ProgramData%\CertFlow\Substation\state on Windows, where it runs as a service)
package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/clm-platform/gateway/internal/agent"
	"github.com/clm-platform/gateway/internal/config"
	"github.com/clm-platform/gateway/internal/executor"
	"github.com/clm-platform/gateway/internal/keystore"
)

var version = "2.1.0"

func main() {
	if len(os.Args) > 1 && (os.Args[1] == "version" || os.Args[1] == "--version") {
		fmt.Println(version)
		return
	}
	out := os.Stdout
	var w = io.Writer(out)
	if isService() {
		w = serviceLog()
	}
	log := slog.New(slog.NewJSONHandler(w, nil))
	if handled, err := runAsService(func(ctx context.Context) error { return run(ctx, log) }); handled {
		if err != nil {
			log.Error("service stopped", "err", err.Error())
			os.Exit(1)
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, log); err != nil {
		log.Error("substation stopped", "err", err.Error())
		os.Exit(1)
	}
}

func run(ctx context.Context, log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(cfg.StateDir, 0o700); err != nil {
		return err
	}
	if err := keystore.HardenStateDir(cfg.StateDir); err != nil {
		log.Warn("could not restrict access to the state directory", "dir", cfg.StateDir, "err", err.Error())
	}
	keys, err := keystore.Open(cfg.StateDir)
	if err != nil {
		return err
	}
	log.Info("substation starting", "version", version, "stateDir", cfg.StateDir, "keyProtection", keystore.MasterKeySource(cfg.StateDir))

	a := &agent.Agent{Cfg: cfg, Log: log, Version: version}
	if err := a.Init(ctx, &executor.Executor{Cfg: cfg, Keys: keys, Version: version}); err != nil {
		return err
	}
	return a.Run(ctx)
}
