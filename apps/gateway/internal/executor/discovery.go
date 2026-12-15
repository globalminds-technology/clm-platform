package executor

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/clm-platform/protocol"
)

const maxScanTargets = 4096

func scanNetwork(ctx context.Context, p protocol.ScanNetworkPayload, log Logger) protocol.DiscoveryResult {
	timeout := time.Duration(p.TimeoutMs) * time.Millisecond
	if timeout <= 0 || timeout > 30*time.Second {
		timeout = 5 * time.Second
	}
	res := protocol.DiscoveryResult{Certificates: []protocol.DiscoveredCertificate{}}
	targets := p.Targets
	if len(targets) > maxScanTargets {
		targets = targets[:maxScanTargets]
		res.Errors = append(res.Errors, fmt.Sprintf("only the first %d targets were scanned", maxScanTargets))
	}
	for _, t := range targets {
		host, port, err := net.SplitHostPort(t)
		if err != nil {
			host, port = t, "443"
		}
		d := &tls.Dialer{NetDialer: &net.Dialer{Timeout: timeout}, Config: &tls.Config{ServerName: host, InsecureSkipVerify: true}} // inventory only
		dctx, cancel := context.WithTimeout(ctx, timeout)
		conn, err := d.DialContext(dctx, "tcp", net.JoinHostPort(host, port))
		cancel()
		if err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", t, err))
			continue
		}
		certs := conn.(*tls.Conn).ConnectionState().PeerCertificates
		conn.Close()
		if len(certs) > 0 {
			res.Certificates = append(res.Certificates, describe(certs[0], net.JoinHostPort(host, port), host))
		}
	}
	log("INFO", fmt.Sprintf("network scan: %d certificate(s) found, %d error(s)", len(res.Certificates), len(res.Errors)))
	return res
}

func (e *Executor) scanFiles(p protocol.ScanFilesPayload, log Logger) (any, error) {
	res := protocol.DiscoveryResult{Certificates: []protocol.DiscoveredCertificate{}}
	seen := map[string]bool{}
	for _, root := range p.Paths {
		clean, err := checkPath(e.Cfg.AllowedPaths, root)
		if err != nil {
			res.Errors = append(res.Errors, err.Error())
			continue
		}
		_ = filepath.WalkDir(clean, func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return nil
			}
			ext := strings.ToLower(filepath.Ext(path))
			if ext != ".pem" && ext != ".crt" && ext != ".cer" {
				return nil
			}
			if info, err := d.Info(); err != nil || info.Size() > 1<<20 {
				return nil
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return nil
			}
			if block, _ := pem.Decode(data); block != nil && block.Type == "CERTIFICATE" {
				if c, err := x509.ParseCertificate(block.Bytes); err == nil && !c.IsCA {
					dc := describe(c, path, "")
					if !seen[dc.FingerprintSHA256+path] {
						seen[dc.FingerprintSHA256+path] = true
						res.Certificates = append(res.Certificates, dc)
					}
				}
			}
			return nil
		})
	}
	log("INFO", fmt.Sprintf("file scan: %d certificate(s) found", len(res.Certificates)))
	return res, nil
}

func describe(c *x509.Certificate, source, fallbackDomain string) protocol.DiscoveredCertificate {
	sum := sha256.Sum256(c.Raw)
	domain := c.Subject.CommonName
	if domain == "" && len(c.DNSNames) > 0 {
		domain = c.DNSNames[0]
	}
	if domain == "" {
		domain = fallbackDomain
	}
	issuer := c.Issuer.CommonName
	if issuer == "" && len(c.Issuer.Organization) > 0 {
		issuer = c.Issuer.Organization[0]
	}
	algo := c.PublicKeyAlgorithm.String()
	return protocol.DiscoveredCertificate{
		Source: source, Domain: domain, SANs: c.DNSNames, Issuer: issuer,
		SerialNumber: strings.ToUpper(c.SerialNumber.Text(16)), FingerprintSHA256: hex.EncodeToString(sum[:]),
		KeyAlgorithm: algo, NotBefore: c.NotBefore.UTC().Format(time.RFC3339), NotAfter: c.NotAfter.UTC().Format(time.RFC3339),
	}
}
