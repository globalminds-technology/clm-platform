// Package api serves the substation-facing endpoints over mutual TLS.
package api

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/clm-platform/hub/internal/pki"
	"github.com/clm-platform/hub/internal/store"
	"github.com/clm-platform/protocol"
)

type Server struct {
	Store          *store.Store
	PKI            *pki.Authority
	Log            *slog.Logger
	ClientCertTTL  time.Duration
	MaxJobsPerPoll int
	Stats          Stats // counters reported in the hub heartbeat (SaaS Controller)
}

const maxBody = 5 << 20 // 5 MiB (discovery results)

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.health)
	mux.HandleFunc("POST "+protocol.PathEnroll, s.enroll)
	mux.HandleFunc("POST "+protocol.PathPoll, s.withGateway(s.poll))
	mux.HandleFunc("POST "+protocol.PathRotate, s.withGateway(s.rotate))
	mux.HandleFunc("POST "+protocol.PathJobPrefix+"{id}/start", s.withGateway(s.startJob))
	mux.HandleFunc("POST "+protocol.PathJobPrefix+"{id}/events", s.withGateway(s.jobEvent))
	mux.HandleFunc("POST "+protocol.PathJobPrefix+"{id}/result", s.withGateway(s.jobResult))
	return mux
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.Store.Ping(ctx); err != nil {
		writeErr(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

type gatewayHandler func(w http.ResponseWriter, r *http.Request, g *store.Gateway)

// withGateway authenticates the caller by its verified client certificate. The TLS
// layer has already checked the chain against the substation CA; here the exact
// certificate must also be the one currently registered (so rotated-out or
// re-enrolled certificates stop working immediately). Identity never comes from the body.
func (s *Server) withGateway(next gatewayHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.TLS == nil || len(r.TLS.VerifiedChains) == 0 || len(r.TLS.PeerCertificates) == 0 {
			writeErr(w, http.StatusUnauthorized, "client certificate required")
			return
		}
		fp := pki.Fingerprint(r.TLS.PeerCertificates[0])
		g, err := s.Store.GatewayByFingerprint(r.Context(), fp)
		if errors.Is(err, store.ErrNotFound) {
			s.Log.Warn("rejected unknown client certificate", "fingerprint", fp, "remote", r.RemoteAddr)
			writeErr(w, http.StatusUnauthorized, "client certificate is not registered")
			return
		}
		if err != nil {
			s.fail(w, "gateway lookup", err)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		next(w, r, g)
	}
}

func (s *Server) enroll(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req protocol.EnrollRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	tenantID, gatewayID, raw, ok := parseEnrollmentToken(req.Token)
	if !ok {
		writeErr(w, http.StatusUnauthorized, "invalid enrollment token")
		return
	}
	sum := sha256.Sum256([]byte(raw))
	var issued []byte
	pollSec, err := s.Store.Enroll(r.Context(), store.Enrollment{
		TenantID: tenantID, GatewayID: gatewayID, TokenHash: hex.EncodeToString(sum[:]),
		Hostname: trim(req.Hostname, 255), IP: trim(req.IP, 45), Version: trim(req.Version, 50), OS: trim(req.OS, 64),
	}, func() (string, string, time.Time, error) {
		cert, certPEM, err := s.PKI.IssueClientCert(req.CSRPem, gatewayID, tenantID, s.ClientCertTTL)
		if err != nil {
			return "", "", time.Time{}, &badRequest{err}
		}
		issued = certPEM
		return pki.Fingerprint(cert), pki.SerialHex(cert), cert.NotAfter, nil
	})
	var br *badRequest
	switch {
	case errors.As(err, &br):
		writeErr(w, http.StatusBadRequest, br.Error())
		return
	case errors.Is(err, store.ErrNotFound):
		writeErr(w, http.StatusUnauthorized, "enrollment token is invalid, expired or already used")
		return
	case err != nil:
		s.fail(w, "enroll", err)
		return
	}
	s.Stats.Enrollments.Add(1)
	s.Log.Info("substation enrolled", "gateway", gatewayID, "tenant", tenantID, "hostname", req.Hostname)
	writeJSON(w, http.StatusOK, protocol.EnrollResponse{
		GatewayID: gatewayID, TenantID: tenantID, ClientCertPem: string(issued), CACertPem: string(s.PKI.CACertPEM),
		JobSigningPublicKey: base64.StdEncoding.EncodeToString(s.PKI.SigningPublicKey()), PollIntervalSec: pollSec,
	})
}

func (s *Server) rotate(w http.ResponseWriter, r *http.Request, g *store.Gateway) {
	var req protocol.RotateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	cert, certPEM, err := s.PKI.IssueClientCert(req.CSRPem, g.ID, g.TenantID, s.ClientCertTTL)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.Store.RotateCert(r.Context(), g, pki.Fingerprint(cert), pki.SerialHex(cert), cert.NotAfter); err != nil {
		s.fail(w, "rotate", err)
		return
	}
	s.Log.Info("client certificate rotated", "gateway", g.ID, "expires", cert.NotAfter)
	writeJSON(w, http.StatusOK, protocol.RotateResponse{ClientCertPem: string(certPEM), CACertPem: string(s.PKI.CACertPEM)})
}

func (s *Server) poll(w http.ResponseWriter, r *http.Request, g *store.Gateway) {
	var req protocol.PollRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	cached := make([]string, 0, len(req.CachedJobIDs))
	for _, id := range req.CachedJobIDs {
		if uuidRe.MatchString(id) {
			cached = append(cached, strings.ToLower(id))
		}
	}
	rows, revoked, err := s.Store.Poll(r.Context(), g, store.PollInfo{
		Version: trim(req.Version, 50), Hostname: trim(req.Hostname, 255), IP: trim(req.IP, 45), OS: trim(req.OS, 64), Metrics: req.Metrics,
		KEKPublicKey: validKEK(req.KEKPublicKey),
	}, cached, s.MaxJobsPerPoll)
	if err != nil {
		s.fail(w, "poll", err)
		return
	}
	resp := protocol.PollResponse{
		ServerTime:       protocol.FormatTime(time.Now()),
		Jobs:             make([]protocol.SignedJob, 0, len(rows)),
		RevokedJobIDs:    revoked,
		NextPollAfterSec: jitter(g.PollIntervalSec),
	}
	if resp.RevokedJobIDs == nil {
		resp.RevokedJobIDs = []string{}
	}
	if g.CertExpiresAt != nil {
		resp.CertRenewAfter = protocol.FormatTime(g.CertExpiresAt.Add(-7 * 24 * time.Hour))
	}
	for _, j := range rows {
		// The database stores sha256(payload::text) at creation; a mismatch means the
		// row was altered after it was written. Such a job is never signed.
		if protocol.PayloadHash(j.Payload) != j.PayloadSHA256 {
			s.Log.Error("job payload integrity check failed; not signing", "job", j.ID, "gateway", g.ID)
			_ = s.Store.FailJob(r.Context(), g, j.ID, "payload integrity check failed at hub")
			continue
		}
		sj := protocol.SignedJob{
			ID: j.ID, GatewayID: j.GatewayID, TenantID: j.TenantID, Kind: j.Kind, Type: j.Type,
			NotBefore: protocol.FormatTime(j.NotBefore), ExpiresAt: protocol.FormatTime(j.ExpiresAt),
			Payload: j.Payload, PayloadSHA256: j.PayloadSHA256,
		}
		protocol.Sign(s.PKI.SigningKey, &sj)
		resp.Jobs = append(resp.Jobs, sj)
	}
	s.Stats.Polls.Add(1)
	s.Stats.JobsDelivered.Add(int64(len(resp.Jobs)))
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) jobID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("id")
	if !uuidRe.MatchString(id) {
		writeErr(w, http.StatusBadRequest, "invalid job id")
		return "", false
	}
	return id, true
}

func (s *Server) startJob(w http.ResponseWriter, r *http.Request, g *store.Gateway) {
	id, ok := s.jobID(w, r)
	if !ok {
		return
	}
	s.jobWrite(w, "start", s.Store.StartJob(r.Context(), g, id))
}

func (s *Server) jobEvent(w http.ResponseWriter, r *http.Request, g *store.Gateway) {
	id, ok := s.jobID(w, r)
	if !ok {
		return
	}
	var ev protocol.JobEvent
	if err := json.NewDecoder(r.Body).Decode(&ev); err != nil || strings.TrimSpace(ev.Message) == "" {
		writeErr(w, http.StatusBadRequest, "invalid event")
		return
	}
	level := strings.ToUpper(ev.Level)
	if level != "WARN" && level != "ERROR" {
		level = "INFO"
	}
	s.jobWrite(w, "event", s.Store.AddEvent(r.Context(), g, id, level, trim(ev.Message, 2000)))
}

func (s *Server) jobResult(w http.ResponseWriter, r *http.Request, g *store.Gateway) {
	id, ok := s.jobID(w, r)
	if !ok {
		return
	}
	var res protocol.JobResult
	if err := json.NewDecoder(r.Body).Decode(&res); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if res.Status != "COMPLETED" && res.Status != "FAILED" {
		writeErr(w, http.StatusBadRequest, "status must be COMPLETED or FAILED")
		return
	}
	if len(res.Result) > 0 && !json.Valid(res.Result) {
		writeErr(w, http.StatusBadRequest, "result must be JSON")
		return
	}
	s.Stats.Results.Add(1)
	s.jobWrite(w, "result", s.Store.CompleteJob(r.Context(), g, id, res.Status, res.Result, trim(res.Error, 4000)))
}

func (s *Server) jobWrite(w http.ResponseWriter, op string, err error) {
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	case errors.Is(err, store.ErrNotFound):
		writeErr(w, http.StatusNotFound, "job not found for this gateway")
	case errors.Is(err, store.ErrConflict):
		writeErr(w, http.StatusConflict, "job was cancelled, expired or already finished")
	default:
		s.fail(w, op, err)
	}
}

func (s *Server) fail(w http.ResponseWriter, op string, err error) {
	s.Stats.Errors.Add(1)
	s.Log.Error("request failed", "op", op, "err", err)
	writeErr(w, http.StatusInternalServerError, "internal error")
}

type badRequest struct{ err error }

func (b *badRequest) Error() string { return b.err.Error() }

// parseEnrollmentToken decodes "clm_enroll_" + base64url("tenantId:gatewayId:secret").
func parseEnrollmentToken(tok string) (tenantID, gatewayID, raw string, ok bool) {
	decoded, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(strings.TrimPrefix(tok, "clm_enroll_"), "="))
	if err != nil {
		return "", "", "", false
	}
	parts := strings.SplitN(string(decoded), ":", 3)
	if len(parts) != 3 || !uuidRe.MatchString(parts[0]) || !uuidRe.MatchString(parts[1]) || len(parts[2]) < 16 {
		return "", "", "", false
	}
	return parts[0], parts[1], parts[2], true
}

// jitter spreads polls by ±20% so substations don't synchronise.
func jitter(sec int) int {
	if sec <= 0 {
		sec = 300
	}
	spread := sec / 5
	if spread == 0 {
		return sec
	}
	n := time.Now().UnixNano() % int64(2*spread+1)
	return sec - spread + int(n)
}

func trim(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) > n {
		return s[:n]
	}
	return s
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// validKEK accepts only a base64-encoded 32-byte X25519 public key.
func validKEK(v string) string {
	raw, err := base64.StdEncoding.DecodeString(v)
	if err != nil || len(raw) != 32 {
		return ""
	}
	return v
}
