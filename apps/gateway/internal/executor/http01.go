package executor

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/clm-platform/gateway/internal/identity"
	"github.com/clm-platform/protocol"
)

var tokenRe = regexp.MustCompile(`^[A-Za-z0-9_-]{16,256}$`)

// http01 publishes or removes an ACME HTTP-01 challenge file under the web root.
func (e *Executor) http01(publish bool, p protocol.HTTP01Payload, log Logger) (any, error) {
	if !tokenRe.MatchString(p.Token) {
		return nil, errors.New("invalid ACME token")
	}
	root, err := checkPath(e.Cfg.AllowedPaths, p.Webroot)
	if err != nil {
		return nil, err
	}
	path := filepath.Join(root, ".well-known", "acme-challenge", p.Token)
	if !publish {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
		log("INFO", "removed HTTP-01 challenge "+p.Token)
		return map[string]string{"removed": path}, nil
	}
	if !strings.HasPrefix(p.KeyAuthorization, p.Token+".") {
		return nil, errors.New("keyAuthorization must start with the token")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	if err := identity.WriteFileAtomic(path, []byte(p.KeyAuthorization), 0o644); err != nil {
		return nil, err
	}
	log("INFO", "published HTTP-01 challenge "+p.Token)
	return map[string]string{"published": path}, nil
}

// upgrade downloads a new agent binary over HTTPS, checks its SHA-256 (from the signed
// job) and atomically replaces the running executable. The service manager restarts it.
func (e *Executor) upgrade(ctx context.Context, p protocol.UpgradePayload, log Logger) (any, error) {
	if !strings.HasPrefix(p.URL, "https://") {
		return nil, errors.New("upgrade URL must be https")
	}
	if len(p.SHA256) != 64 {
		return nil, errors.New("upgrade sha256 is required")
	}
	if p.Version == e.Version {
		return map[string]string{"status": "already at " + p.Version}, nil
	}
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	exe, _ = filepath.EvalSymlinks(exe)
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, p.URL, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("download failed: %s", resp.Status)
	}
	tmp := exe + ".new"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return nil, err
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), io.LimitReader(resp.Body, 512<<20))
	f.Close()
	if err != nil {
		os.Remove(tmp)
		return nil, err
	}
	if got := hex.EncodeToString(h.Sum(nil)); !strings.EqualFold(got, p.SHA256) {
		os.Remove(tmp)
		return nil, fmt.Errorf("checksum mismatch: got %s", got)
	}
	if runtime.GOOS == "windows" {
		// A running .exe cannot be replaced, but it can be renamed out of the way.
		old := exe + ".old"
		_ = os.Remove(old)
		if err := os.Rename(exe, old); err != nil {
			os.Remove(tmp)
			return nil, err
		}
		if err := os.Rename(tmp, exe); err != nil {
			_ = os.Rename(old, exe)
			os.Remove(tmp)
			return nil, err
		}
	} else if err := os.Rename(tmp, exe); err != nil {
		os.Remove(tmp)
		return nil, err
	}
	log("INFO", fmt.Sprintf("agent binary replaced with %s; restarting", p.Version))
	if e.OnUpgrade != nil {
		e.OnUpgrade()
	}
	return map[string]string{"upgradedTo": p.Version}, nil
}
