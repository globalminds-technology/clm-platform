package executor

import (
	"bytes"
	"context"
	"crypto"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/clm-platform/gateway/internal/identity"
	"github.com/clm-platform/protocol"
)

type backup struct {
	path    string
	existed bool
	data    []byte
	mode    os.FileMode
	owner   *fileOwner
}

// ownUserProfiles read their key as their own user, not as root.
var ownUserProfiles = map[string]bool{"TOMCAT": true, "POSTGRESQL": true, "MONGODB": true}

// installAs says who gets a written file and with which rights. An existing file keeps its
// owner and group access, so an admin's setup survives renewals. A new file of a service that
// runs as its own user goes to the owner of its folder. Nothing is ever open to everyone.
func installAs(profile, path string, mode os.FileMode, old backup) (*fileOwner, os.FileMode) {
	if old.existed {
		return old.owner, mode | old.mode&0o060
	}
	if ownUserProfiles[profile] {
		return folderOwner(path), mode
	}
	return nil, mode
}

// installCert: validate -> back up -> write atomically -> config test -> reload ->
// verify -> on any failure restore the backups and reload again.
func (e *Executor) installCert(ctx context.Context, p protocol.InstallCertPayload, log Logger) (any, error) {
	profileName := strings.ToUpper(p.Profile)
	profile, ok := e.Cfg.Profiles[profileName]
	if !ok {
		return nil, fmt.Errorf("unknown execution profile %q", p.Profile)
	}
	leaf, chain, err := parseCerts(p.CertificatePem, p.ChainPem)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	if now.After(leaf.NotAfter) {
		return nil, fmt.Errorf("refusing to install: certificate expired at %s", leaf.NotAfter.UTC().Format(time.RFC3339))
	}
	keyPEM, key, err := e.Keys.PEM(p.KeyID)
	if err != nil {
		return nil, err
	}
	if !publicKeysEqual(key.Public(), leaf.PublicKey) {
		return nil, errors.New("certificate does not match the private key held for keyId " + p.KeyID)
	}
	fp := sha256.Sum256(leaf.Raw)
	fingerprint := hex.EncodeToString(fp[:])

	leafPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leaf.Raw})
	var chainPEM []byte
	for _, c := range chain {
		chainPEM = append(chainPEM, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: c.Raw})...)
	}
	switch profileName {
	case "IIS", "WINDOWS_STORE", "MSSQL":
		return e.installWindows(ctx, profileName, p, leaf, chain, key, fingerprint, log)
	case "KUBERNETES":
		return e.installKubernetes(ctx, profile, p, append(append([]byte{}, leafPEM...), chainPEM...), keyPEM, fingerprint, log)
	}
	if profileName == "APACHE" {
		debian, redhat := dirExists("/etc/apache2"), dirExists("/etc/httpd")
		p.CertPath = remapApachePath(p.CertPath, debian, redhat)
		p.KeyPath = remapApachePath(p.KeyPath, debian, redhat)
		p.ChainPath = remapApachePath(p.ChainPath, debian, redhat)
	}
	mode := os.FileMode(0o640)
	if p.FileMode != "" {
		m, err := strconv.ParseUint(p.FileMode, 8, 32)
		if err != nil || m&0o007 != 0 {
			return nil, fmt.Errorf("fileMode %q is invalid (no world access allowed)", p.FileMode)
		}
		mode = os.FileMode(m)
	}

	// What to write. Without chainPath the certificate file holds the full chain.
	type file struct {
		path string
		data []byte
		mode os.FileMode
	}
	var files []file
	certData := leafPEM
	if p.ChainPath == "" {
		certData = append(append([]byte{}, leafPEM...), chainPEM...)
	}
	if profileName == "TOMCAT" {
		if p.KeystorePath == "" {
			return nil, errors.New("keystorePath is required for TOMCAT")
		}
		ks, err := tomcatKeystore(profile, key, leaf, chain)
		if err != nil {
			return nil, err
		}
		files = append(files, file{p.KeystorePath, ks, 0o600})
	} else {
		if p.CertPath != "" {
			files = append(files, file{p.CertPath, certData, mode})
		}
		if p.KeyPath != "" {
			files = append(files, file{p.KeyPath, keyPEM, 0o600})
		}
		if p.ChainPath != "" && len(chainPEM) > 0 {
			files = append(files, file{p.ChainPath, chainPEM, mode})
		}
		if p.BundlePath != "" {
			files = append(files, file{p.BundlePath, append(append([]byte{}, keyPEM...), certData...), 0o600})
		}
	}
	if len(files) == 0 {
		return nil, errors.New("no target paths given")
	}
	for i := range files {
		clean, err := checkPath(e.Cfg.AllowedPaths, files[i].path)
		if err != nil {
			return nil, err
		}
		files[i].path = clean
	}

	// Back up current files.
	var backups []backup
	for _, f := range files {
		b := backup{path: f.path}
		if st, err := os.Stat(f.path); err == nil {
			data, err := os.ReadFile(f.path)
			if err != nil {
				return nil, fmt.Errorf("backup %s: %w", f.path, err)
			}
			b.existed, b.data, b.mode, b.owner = true, data, st.Mode().Perm(), ownerOf(f.path)
		}
		backups = append(backups, b)
	}
	res := protocol.InstallCertResult{FingerprintSHA256: fingerprint}

	rollback := func(cause error) (any, error) {
		log("ERROR", "install failed, rolling back: "+cause.Error())
		for _, b := range backups {
			if b.existed {
				_ = identity.WriteFileAtomic(b.path, b.data, b.mode)
				_ = setOwner(b.path, b.owner)
			} else {
				_ = os.Remove(b.path)
			}
		}
		res.RolledBack = true
		if len(profile.Reload) > 0 {
			if out, err := run(ctx, profile.Reload); err != nil {
				log("ERROR", "reload after rollback failed: "+err.Error()+" "+out)
			} else {
				log("INFO", "previous certificate restored and service reloaded")
			}
		}
		return res, cause
	}

	for i, f := range files {
		owner, mode := installAs(profileName, f.path, f.mode, backups[i])
		dir, newDir := dirOf(f.path), !dirExists(dirOf(f.path))
		if err := os.MkdirAll(dir, 0o750); err != nil {
			return rollback(err)
		}
		if newDir && ownUserProfiles[profileName] {
			if err := setOwner(dir, owner); err != nil {
				return rollback(fmt.Errorf("set the owner of %s: %w", dir, err))
			}
		}
		if err := identity.WriteFileAtomic(f.path, f.data, mode); err != nil {
			return rollback(fmt.Errorf("write %s: %w", f.path, err))
		}
		if err := setOwner(f.path, owner); err != nil {
			return rollback(fmt.Errorf("set the owner of %s: %w", f.path, err))
		}
		res.FilesWritten = append(res.FilesWritten, f.path)
	}
	log("INFO", fmt.Sprintf("wrote %d file(s) for %s (%s)", len(files), siteName(leaf), profileName))

	// Optional: give nginx an HTTPS server block for this certificate. Never blocks the install;
	// the config test below rolls the file back if it breaks nginx.
	if profileName == "NGINX" && p.ConfigureWebServer {
		names := webNames(leaf.DNSNames, leaf.Subject.CommonName)
		confPath, conf, skip := planNginxConfig(names, filepath.Clean(p.CertPath), filepath.Clean(p.KeyPath), p.ChainPath,
			nginxDump(ctx), dirExists, dirExists(nginxConfDir))
		switch {
		case skip != "":
			res.WebServerNote = "nginx was not changed: " + skip
			log("INFO", res.WebServerNote)
		default:
			b := backup{path: confPath}
			if st, err := os.Stat(confPath); err == nil {
				if data, err := os.ReadFile(confPath); err == nil {
					b.existed, b.data, b.mode = true, data, st.Mode().Perm()
				}
			}
			if err := identity.WriteFileAtomic(confPath, []byte(conf), 0o644); err != nil {
				res.WebServerNote = "could not write the nginx server block (" + err.Error() + "). Add one yourself pointing at " + p.CertPath
				log("WARN", res.WebServerNote)
			} else {
				backups = append(backups, b)
				res.WebServerConfigured = true
				res.WebServerNote = "wrote " + confPath + " (HTTPS on 443 and http to https redirect)"
				log("INFO", res.WebServerNote)
			}
		}
	}

	// Same for Apache: one managed virtual-host file per certificate, only when no existing config
	// already serves the name.
	if profileName == "APACHE" && p.ConfigureWebServer {
		names := webNames(leaf.DNSNames, leaf.Subject.CommonName)
		status, modules := apacheInfo(ctx)
		confPath, conf, skip := planApacheConfig(names, filepath.Clean(p.CertPath), filepath.Clean(p.KeyPath),
			cleanOptional(p.ChainPath), status, modules, apacheConfDir())
		if skip != "" {
			res.WebServerNote = "Apache was not changed: " + skip
			log("INFO", res.WebServerNote)
		} else {
			b := backup{path: confPath}
			if st, err := os.Stat(confPath); err == nil {
				if data, err := os.ReadFile(confPath); err == nil {
					b.existed, b.data, b.mode = true, data, st.Mode().Perm()
				}
			}
			if err := identity.WriteFileAtomic(confPath, []byte(conf), 0o644); err != nil {
				res.WebServerNote = "could not write the Apache virtual host (" + err.Error() + "). Add one yourself pointing at " + p.CertPath
				log("WARN", res.WebServerNote)
			} else {
				backups = append(backups, b)
				res.WebServerConfigured = true
				res.WebServerNote = "wrote " + confPath + " (HTTPS on 443 and http to https redirect)"
				log("INFO", res.WebServerNote)
			}
		}
	}

	if len(profile.Test) > 0 {
		if out, err := run(ctx, profile.Test); err != nil {
			return rollback(fmt.Errorf("config test %q failed: %v %s", strings.Join(profile.Test, " "), err, out))
		}
		log("INFO", "config test passed: "+strings.Join(profile.Test, " "))
	}
	if len(profile.Reload) > 0 {
		if out, err := run(ctx, profile.Reload); err != nil {
			return rollback(fmt.Errorf("reload %q failed: %v %s", strings.Join(profile.Reload, " "), err, out))
		}
		res.Reloaded = true
		log("INFO", "reloaded: "+strings.Join(profile.Reload, " "))
	}
	if p.VerifyHost != "" {
		port := p.VerifyPort
		if port == 0 {
			port = 443
		}
		if err := verifyServed(ctx, p.VerifyHost, port, siteName(leaf), fingerprint); err != nil {
			if !p.VerifySoft {
				return rollback(err)
			}
			res.VerifyNote = err.Error()
			log("WARN", "HTTPS check did not pass (certificate kept): "+err.Error())
		} else {
			res.Verified = true
			log("INFO", fmt.Sprintf("verified: %s:%d serves the new certificate", p.VerifyHost, port))
		}
	}
	return res, nil
}

func parseCerts(certPEM, chainPEM string) (*x509.Certificate, []*x509.Certificate, error) {
	var all []*x509.Certificate
	rest := []byte(certPEM + "\n" + chainPEM)
	for {
		var block *pem.Block
		block, rest = pem.Decode(rest)
		if block == nil {
			break
		}
		if block.Type != "CERTIFICATE" {
			continue
		}
		c, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			return nil, nil, fmt.Errorf("invalid certificate: %w", err)
		}
		all = append(all, c)
	}
	if len(all) == 0 {
		return nil, nil, errors.New("certificatePem contains no certificate")
	}
	return all[0], all[1:], nil
}

func publicKeysEqual(a crypto.PublicKey, b any) bool {
	type eq interface{ Equal(crypto.PublicKey) bool }
	k, ok := a.(eq)
	return ok && k.Equal(b)
}

func run(ctx context.Context, argv []string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	var out bytes.Buffer
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Stdout, cmd.Stderr = &out, &out
	err := cmd.Run()
	s := strings.TrimSpace(out.String())
	if len(s) > 1000 {
		s = s[:1000]
	}
	return s, err
}

// siteName is the name a client asks for. Some public CAs leave the subject empty and name the
// site only in the SANs; without a name the server would answer with its default site.
func siteName(leaf *x509.Certificate) string {
	if leaf.Subject.CommonName != "" {
		return leaf.Subject.CommonName
	}
	for _, n := range leaf.DNSNames {
		if !strings.HasPrefix(n, "*.") {
			return n
		}
	}
	if len(leaf.DNSNames) > 0 {
		return leaf.DNSNames[0]
	}
	return ""
}

// verifyServed checks over TLS that host:port now serves the certificate with this
// fingerprint. Retries briefly while the service finishes reloading.
func verifyServed(ctx context.Context, host string, port int, sni, fingerprint string) error {
	addr := net.JoinHostPort(host, strconv.Itoa(port))
	var last string
	for i := 0; i < 10; i++ {
		d := &tls.Dialer{Config: &tls.Config{ServerName: sni, InsecureSkipVerify: true}} // identity is checked by fingerprint below
		dctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		conn, err := d.DialContext(dctx, "tcp", addr)
		cancel()
		if err == nil {
			certs := conn.(*tls.Conn).ConnectionState().PeerCertificates
			conn.Close()
			if len(certs) > 0 {
				sum := sha256.Sum256(certs[0].Raw)
				got := hex.EncodeToString(sum[:])
				if got == fingerprint {
					return nil
				}
				last = "served fingerprint " + got[:16] + "… does not match"
			}
		} else {
			last = err.Error()
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
	}
	return fmt.Errorf("verification of %s failed: %s", addr, last)
}

func dirOf(p string) string {
	i := strings.LastIndexAny(p, `/\`)
	if i <= 0 {
		return "/"
	}
	return p[:i]
}
