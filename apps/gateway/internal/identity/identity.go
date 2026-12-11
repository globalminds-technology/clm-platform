// Package identity manages the substation's mTLS identity: a locally generated key,
// the client certificate issued by the hub and the pinned job-signing public key.
package identity

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"os"
	"path/filepath"
	"time"
)

type State struct {
	GatewayID           string `json:"gatewayId"`
	TenantID            string `json:"tenantId"`
	JobSigningPublicKey string `json:"jobSigningPublicKey"`
	PollIntervalSec     int    `json:"pollIntervalSec"`
	CertRenewAfter      string `json:"certRenewAfter,omitempty"`
}

type Identity struct {
	dir   string
	State State
	Cert  tls.Certificate
	CA    *x509.CertPool
	Leaf  *x509.Certificate
}

func paths(dir string) (state, key, cert, ca string) {
	d := filepath.Join(dir, "identity")
	return filepath.Join(d, "state.json"), filepath.Join(d, "client.key"), filepath.Join(d, "client.crt"), filepath.Join(d, "ca.crt")
}

var ErrNotEnrolled = errors.New("substation is not enrolled")

func Load(dir string) (*Identity, error) {
	statePath, keyPath, certPath, caPath := paths(dir)
	data, err := os.ReadFile(statePath)
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotEnrolled
	}
	if err != nil {
		return nil, err
	}
	id := &Identity{dir: dir}
	if err := json.Unmarshal(data, &id.State); err != nil {
		return nil, err
	}
	if err := id.loadCert(keyPath, certPath, caPath); err != nil {
		return nil, err
	}
	return id, nil
}

func (id *Identity) loadCert(keyPath, certPath, caPath string) error {
	pair, err := tls.LoadX509KeyPair(certPath, keyPath)
	if err != nil {
		return err
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return err
	}
	caPEM, err := os.ReadFile(caPath)
	if err != nil {
		return err
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(caPEM) {
		return errors.New("identity CA bundle is empty")
	}
	id.Cert, id.Leaf, id.CA = pair, leaf, pool
	return nil
}

func (id *Identity) SigningKey() (ed25519.PublicKey, error) {
	b, err := base64.StdEncoding.DecodeString(id.State.JobSigningPublicKey)
	if err != nil || len(b) != ed25519.PublicKeySize {
		return nil, errors.New("pinned job signing key is invalid")
	}
	return ed25519.PublicKey(b), nil
}

// PendingKey is a freshly generated identity key with its CSR, not yet persisted.
type PendingKey struct {
	key    *ecdsa.PrivateKey
	CSRPem string
}

func NewPendingKey(hostname string) (*PendingKey, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	der, err := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{Subject: pkix.Name{CommonName: hostname}}, key)
	if err != nil {
		return nil, err
	}
	return &PendingKey{key: key, CSRPem: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE REQUEST", Bytes: der}))}, nil
}

// Save persists key, certificate, CA and state (all 0600) and reloads the identity.
func Save(dir string, pk *PendingKey, certPEM, caPEM string, st State) (*Identity, error) {
	statePath, keyPath, certPath, caPath := paths(dir)
	if err := os.MkdirAll(filepath.Dir(statePath), 0o700); err != nil {
		return nil, err
	}
	keyDER, err := x509.MarshalPKCS8PrivateKey(pk.key)
	if err != nil {
		return nil, err
	}
	stateJSON, _ := json.MarshalIndent(st, "", "  ")
	for path, data := range map[string][]byte{
		keyPath:   pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER}),
		certPath:  []byte(certPEM),
		caPath:    []byte(caPEM),
		statePath: stateJSON,
	} {
		if err := WriteFileAtomic(path, data, 0o600); err != nil {
			return nil, err
		}
	}
	return Load(dir)
}

func (id *Identity) SaveState() error {
	statePath, _, _, _ := paths(id.dir)
	b, _ := json.MarshalIndent(id.State, "", "  ")
	return WriteFileAtomic(statePath, b, 0o600)
}

// NeedsRotation reports whether the client certificate should be renewed now.
func (id *Identity) NeedsRotation(now time.Time) bool {
	if t, err := time.Parse(time.RFC3339Nano, id.State.CertRenewAfter); err == nil && now.After(t) {
		return true
	}
	return now.After(id.Leaf.NotAfter.Add(-7 * 24 * time.Hour))
}

// WriteFileAtomic writes via a temp file and rename so readers never see partial data.
func WriteFileAtomic(path string, data []byte, mode os.FileMode) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(mode); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
