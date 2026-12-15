//go:build windows

package main

import (
	"context"
	"io"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/svc"
)

const serviceName = "CertFlowSubstation"

// runAsService runs under the Windows Service Control Manager when started by it.
// It returns handled=false when started from a console.
func runAsService(run func(ctx context.Context) error) (bool, error) {
	isSvc, err := svc.IsWindowsService()
	if err != nil || !isSvc {
		return false, err
	}
	return true, svc.Run(serviceName, &handler{run: run})
}

type handler struct {
	run func(ctx context.Context) error
}

func (h *handler) Execute(_ []string, req <-chan svc.ChangeRequest, st chan<- svc.Status) (bool, uint32) {
	st <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- h.run(ctx) }()
	st <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for {
		select {
		case c := <-req:
			switch c.Cmd {
			case svc.Interrogate:
				st <- c.CurrentStatus
			case svc.Stop, svc.Shutdown:
				st <- svc.Status{State: svc.StopPending}
				cancel()
				<-done
				return false, 0
			}
		case err := <-done:
			// Stopped on its own: an error, or a self-upgrade. Exit with a service
			// error so the SCM recovery action (set by install.ps1) restarts it.
			if err != nil {
				return true, 1
			}
			return true, 2
		}
	}
}

// serviceLog is where a service writes its JSON log (it has no console).
func serviceLog() io.Writer {
	dir := filepath.Join(os.Getenv("ProgramData"), "CertFlow", "Substation", "logs")
	_ = os.MkdirAll(dir, 0o700)
	f, err := os.OpenFile(filepath.Join(dir, "substation.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return os.Stdout
	}
	return f
}

func isService() bool {
	ok, _ := svc.IsWindowsService()
	return ok
}
