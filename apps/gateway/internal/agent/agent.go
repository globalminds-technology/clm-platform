// Package agent is the substation main loop.
//
//   - poll the hub (outbound mTLS only), verify each job's signature, cache it locally
//   - run cached jobs when notBefore arrives, even if the hub is unreachable
//   - refuse jobs whose window has passed (job hold rule)
//   - deliver results through a local outbox, retried until the hub confirms
package agent

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/clm-platform/gateway/internal/config"
	"github.com/clm-platform/gateway/internal/executor"
	"github.com/clm-platform/gateway/internal/hubclient"
	"github.com/clm-platform/gateway/internal/identity"
	"github.com/clm-platform/gateway/internal/jobstore"
	"github.com/clm-platform/gateway/internal/sysinfo"
	"github.com/clm-platform/protocol"
)

type Agent struct {
	Cfg     *config.Config
	Log     *slog.Logger
	Version string

	id       *identity.Identity
	pub      ed25519.PublicKey
	hub      *hubclient.Client
	jobs     *jobstore.Store
	exec     *executor.Executor
	cpu      sysinfo.CPUSampler
	mu       sync.Mutex // serialises job execution
	nextPoll time.Time
	restart  chan struct{}
}

func (a *Agent) Init(ctx context.Context, exec *executor.Executor) error {
	var err error
	if a.jobs, err = jobstore.Open(a.Cfg.StateDir); err != nil {
		return err
	}
	a.exec = exec
	a.restart = make(chan struct{}, 1)
	exec.OnUpgrade = func() { a.restart <- struct{}{} }

	a.id, err = identity.Load(a.Cfg.StateDir)
	if errors.Is(err, identity.ErrNotEnrolled) {
		if err = a.enroll(ctx); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	if a.pub, err = a.id.SigningKey(); err != nil {
		return err
	}
	a.hub = hubclient.New(a.Cfg.HubURL, a.id)
	a.Log.Info("substation ready", "gateway", a.id.State.GatewayID, "tenant", a.id.State.TenantID,
		"clientCertExpires", a.id.Leaf.NotAfter.UTC().Format(time.RFC3339))
	return nil
}

func (a *Agent) enroll(ctx context.Context) error {
	if a.Cfg.EnrollToken == "" {
		return errors.New("not enrolled: set CLM_ENROLL_TOKEN for the first start")
	}
	pk, err := identity.NewPendingKey(sysinfo.Hostname())
	if err != nil {
		return err
	}
	c, err := hubclient.NewEnrollment(a.Cfg.HubURL, a.Cfg.HubCAFile)
	if err != nil {
		return err
	}
	resp, err := c.Enroll(ctx, protocol.EnrollRequest{
		Token: a.Cfg.EnrollToken, CSRPem: pk.CSRPem, Hostname: sysinfo.Hostname(), IP: sysinfo.OutboundIP(),
		Version: a.Version, OS: sysinfo.OS(),
	})
	if err != nil {
		return err
	}
	a.id, err = identity.Save(a.Cfg.StateDir, pk, resp.ClientCertPem, resp.CACertPem, identity.State{
		GatewayID: resp.GatewayID, TenantID: resp.TenantID, JobSigningPublicKey: resp.JobSigningPublicKey, PollIntervalSec: resp.PollIntervalSec,
	})
	if err != nil {
		return err
	}
	a.Log.Info("enrolled with hub", "gateway", resp.GatewayID)
	return nil
}

// Run returns when ctx is cancelled or after a self-upgrade (exit code 0 restarts the service).
func (a *Agent) Run(ctx context.Context) error {
	a.recoverInterrupted()
	tick := time.NewTicker(a.Cfg.TickInterval)
	defer tick.Stop()
	backoff := time.Duration(0)
	for {
		if time.Now().After(a.nextPoll) {
			if err := a.pollOnce(ctx); err != nil {
				backoff = nextBackoff(backoff)
				a.nextPoll = time.Now().Add(backoff)
				a.Log.Warn("hub unreachable; running from local job cache", "err", err.Error(), "retryIn", backoff.String())
			} else {
				backoff = 0
			}
		}
		a.runDue(ctx)
		a.flushOutbox(ctx)
		select {
		case <-ctx.Done():
			return nil
		case <-a.restart:
			a.flushOutbox(ctx)
			return nil
		case <-tick.C:
		}
	}
}

func nextBackoff(cur time.Duration) time.Duration {
	if cur == 0 {
		return 15 * time.Second
	}
	cur *= 2
	if cur > 10*time.Minute {
		cur = 10 * time.Minute
	}
	return cur
}

func (a *Agent) pollOnce(ctx context.Context) error {
	if a.id.NeedsRotation(time.Now()) {
		if err := a.rotate(ctx); err != nil {
			a.Log.Error("client certificate rotation failed", "err", err.Error())
		}
	}
	out := a.jobs.Outgoing()
	kekPub := ""
	if kek, err := a.exec.Keys.KEK(); err == nil {
		kekPub = base64.StdEncoding.EncodeToString(kek.PublicKey().Bytes())
	} else {
		a.Log.Error("key-encryption key unavailable", "err", err.Error())
	}
	resp, err := a.hub.Poll(ctx, protocol.PollRequest{
		KEKPublicKey: kekPub,
		Version:      a.Version, Hostname: sysinfo.Hostname(), IP: sysinfo.OutboundIP(), OS: sysinfo.OS(),
		Metrics: protocol.Metrics{
			CPUPercent: a.cpu.Percent(), MemoryMB: sysinfo.MemoryMB(), UptimeSec: sysinfo.UptimeSec(),
			CachedJobs: len(a.jobs.IDs()), PendingResults: len(out),
		},
		CachedJobIDs: a.jobs.IDs(),
	})
	if err != nil {
		return err
	}
	for _, id := range resp.RevokedJobIDs {
		a.jobs.Delete(id)
		a.Log.Info("job revoked by hub (cancelled or expired); dropped from cache", "job", id)
	}
	for i := range resp.Jobs {
		j := resp.Jobs[i]
		if err := protocol.Verify(a.pub, &j, a.id.State.GatewayID); err != nil {
			a.Log.Error("REJECTED job: verification failed", "job", j.ID, "err", err.Error())
			a.queueResult(j.ID, false, nil, protocol.JobResult{Status: "FAILED", Error: "rejected by substation: " + err.Error()})
			continue
		}
		if a.jobs.Has(j.ID) {
			continue
		}
		if err := a.jobs.Put(jobstore.Entry{Job: j, State: jobstore.StatePending}); err != nil {
			a.Log.Error("cannot cache job", "job", j.ID, "err", err.Error())
			continue
		}
		a.Log.Info("job received", "job", j.ID, "type", j.Type, "notBefore", j.NotBefore, "expiresAt", j.ExpiresAt)
	}
	if resp.CertRenewAfter != "" && resp.CertRenewAfter != a.id.State.CertRenewAfter {
		a.id.State.CertRenewAfter = resp.CertRenewAfter
		_ = a.id.SaveState()
	}
	interval := resp.NextPollAfterSec
	if interval <= 0 {
		interval = 300
	}
	a.nextPoll = time.Now().Add(time.Duration(interval) * time.Second)
	return nil
}

func (a *Agent) rotate(ctx context.Context) error {
	pk, err := identity.NewPendingKey(sysinfo.Hostname())
	if err != nil {
		return err
	}
	resp, err := a.hub.Rotate(ctx, pk.CSRPem)
	if err != nil {
		return err
	}
	st := a.id.State
	st.CertRenewAfter = ""
	id, err := identity.Save(a.Cfg.StateDir, pk, resp.ClientCertPem, resp.CACertPem, st)
	if err != nil {
		return err
	}
	a.id = id
	a.hub = hubclient.New(a.Cfg.HubURL, a.id)
	a.Log.Info("client certificate rotated", "expires", id.Leaf.NotAfter.UTC().Format(time.RFC3339))
	return nil
}

// recoverInterrupted reports jobs that were running when the agent stopped. They are
// not re-run automatically: an install may have been half done, so a person decides.
func (a *Agent) recoverInterrupted() {
	entries, _ := a.jobs.List()
	for _, e := range entries {
		if e.State == jobstore.StateRunning {
			a.Log.Warn("job was interrupted by a restart; reporting as failed", "job", e.Job.ID)
			a.queueResult(e.Job.ID, true, nil, protocol.JobResult{Status: "FAILED", Error: "interrupted: the substation restarted while the job was running"})
			a.jobs.Delete(e.Job.ID)
		}
	}
}

func (a *Agent) runDue(ctx context.Context) {
	a.mu.Lock()
	defer a.mu.Unlock()
	entries, err := a.jobs.List()
	if err != nil {
		return
	}
	now := time.Now()
	for _, e := range entries {
		if e.State != jobstore.StatePending {
			continue
		}
		notBefore, expiresAt, err := protocol.Window(&e.Job)
		if err != nil {
			a.finish(e.Job.ID, false, nil, protocol.JobResult{Status: "FAILED", Error: err.Error()})
			continue
		}
		if now.Before(notBefore) {
			continue
		}
		if !now.Before(expiresAt) {
			// Job hold rule: never start a job after its window (e.g. its certificate's expiry).
			a.Log.Warn("job expired before it could run; refused", "job", e.Job.ID, "expiresAt", e.Job.ExpiresAt)
			a.finish(e.Job.ID, false, nil, protocol.JobResult{Status: "FAILED", Error: "refused: job window ended at " + e.Job.ExpiresAt})
			continue
		}
		a.execute(ctx, e)
	}
}

func (a *Agent) execute(ctx context.Context, e jobstore.Entry) {
	job := e.Job
	started := false
	if err := a.hub.Start(ctx, job.ID); err == nil {
		started = true
	} else if hubclient.IsStatus(err, 409) || hubclient.IsStatus(err, 404) {
		a.Log.Info("hub says job is cancelled or finished; dropping", "job", job.ID)
		a.jobs.Delete(job.ID)
		return
	} else {
		a.Log.Warn("hub unreachable at job start; running offline", "job", job.ID, "err", err.Error())
	}
	e.State = jobstore.StateRunning
	_ = a.jobs.Put(e)

	var events []protocol.JobEvent
	logf := func(level, msg string) {
		a.Log.Info("job event", "job", job.ID, "level", level, "msg", msg)
		events = append(events, protocol.JobEvent{Level: level, Message: msg})
	}
	a.Log.Info("job started", "job", job.ID, "type", job.Type)
	res, err := a.exec.Run(ctx, &job, logf)
	var raw json.RawMessage
	if res != nil {
		raw, _ = json.Marshal(res)
	}
	result := protocol.JobResult{Status: "COMPLETED", Result: raw}
	if err != nil {
		result.Status, result.Error = "FAILED", err.Error()
	}
	a.Log.Info("job finished", "job", job.ID, "status", result.Status)
	a.finish(job.ID, started, events, result)
}

func (a *Agent) finish(jobID string, started bool, events []protocol.JobEvent, r protocol.JobResult) {
	a.queueResult(jobID, started, events, r)
	a.jobs.Delete(jobID)
}

func (a *Agent) queueResult(jobID string, started bool, events []protocol.JobEvent, r protocol.JobResult) {
	if err := a.jobs.PutOutgoing(jobstore.Outgoing{JobID: jobID, Started: started, Events: events, Result: r}); err != nil {
		a.Log.Error("cannot store result", "job", jobID, "err", err.Error())
	}
}

func (a *Agent) flushOutbox(ctx context.Context) {
	for _, o := range a.jobs.Outgoing() {
		if !o.Started {
			if err := a.hub.Start(ctx, o.JobID); err != nil && !hubclient.IsStatus(err, 409) && !hubclient.IsStatus(err, 404) {
				return // hub still unreachable; keep everything for later
			}
			o.Started = true
		}
		for len(o.Events) > 0 {
			if err := a.hub.Event(ctx, o.JobID, o.Events[0]); err != nil && !hubclient.IsStatus(err, 404) {
				_ = a.jobs.PutOutgoing(o)
				return
			}
			o.Events = o.Events[1:]
		}
		err := a.hub.Result(ctx, o.JobID, o.Result)
		switch {
		case err == nil, hubclient.IsStatus(err, 404), hubclient.IsStatus(err, 409), hubclient.IsStatus(err, 400):
			a.jobs.DeleteOutgoing(o.JobID)
			if err != nil {
				a.Log.Warn("hub did not accept result; dropped", "job", o.JobID, "err", err.Error())
			}
		default:
			_ = a.jobs.PutOutgoing(o)
			return
		}
	}
}
