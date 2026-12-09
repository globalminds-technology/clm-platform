// Package executor runs verified jobs. Only the job types below exist; a job can never
// carry a shell command. Reload/test commands and allowed paths come from local config.
package executor

import (
	"context"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"strings"

	"crypto/rand"
	"github.com/clm-platform/gateway/internal/config"
	"github.com/clm-platform/gateway/internal/keystore"
	"github.com/clm-platform/protocol"
)

type Logger func(level, msg string)

type Executor struct {
	Cfg     *config.Config
	Keys    *keystore.Store
	Version string
	// OnUpgrade is called after a new binary has been written; the agent restarts.
	OnUpgrade func()
}

func (e *Executor) Run(ctx context.Context, job *protocol.SignedJob, log Logger) (any, error) {
	switch job.Type {
	case protocol.TypeGenerateCSR:
		var p protocol.GenerateCSRPayload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return e.generateCSR(p, log)
	case protocol.TypeInstallCert:
		var p protocol.InstallCertPayload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return e.installCert(ctx, p, log)
	case protocol.TypeScanNetwork:
		var p protocol.ScanNetworkPayload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return scanNetwork(ctx, p, log), nil
	case protocol.TypeScanFiles:
		var p protocol.ScanFilesPayload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return e.scanFiles(p, log)
	case protocol.TypeHTTP01Publish, protocol.TypeHTTP01Cleanup:
		var p protocol.HTTP01Payload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return e.http01(job.Type == protocol.TypeHTTP01Publish, p, log)
	case protocol.TypeUpgradeAgent:
		var p protocol.UpgradePayload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return e.upgrade(ctx, p, log)
	case protocol.TypeImportKey:
		var p protocol.ImportKeyPayload
		if err := decode(job.Payload, &p); err != nil {
			return nil, err
		}
		return e.importKey(job.GatewayID, p, log)
	default:
		return nil, fmt.Errorf("unsupported job type %q", job.Type)
	}
}

func decode(payload string, v any) error {
	dec := json.NewDecoder(strings.NewReader(payload))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("invalid job payload: %w", err)
	}
	return nil
}

func (e *Executor) generateCSR(p protocol.GenerateCSRPayload, log Logger) (any, error) {
	if p.CommonName == "" {
		return nil, fmt.Errorf("commonName is required")
	}
	key, err := e.Keys.Generate(p.KeyID, p.Algorithm)
	if err != nil {
		return nil, err
	}
	sans := p.SANs
	if len(sans) == 0 {
		sans = []string{p.CommonName}
	}
	der, err := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{
		Subject: pkix.Name{CommonName: p.CommonName}, DNSNames: sans,
	}, key)
	if err != nil {
		return nil, err
	}
	log("INFO", fmt.Sprintf("generated %s key %s on this substation; private key stays local", algoOr(p.Algorithm), p.KeyID))
	return protocol.GenerateCSRResult{KeyID: p.KeyID, CSRPem: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE REQUEST", Bytes: der}))}, nil
}

func algoOr(a string) string {
	if a == "" {
		return "ECDSA_P256"
	}
	return a
}
