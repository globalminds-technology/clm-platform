// Package keystore holds certificate private keys generated on this substation.
// Keys never leave the host; the hub only ever sees CSRs and public certificates.
package keystore

import (
	"crypto"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"

	"github.com/clm-platform/gateway/internal/identity"
)

var keyIDRe = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)

type Store struct {
	dir  string
	seal *sealer
}

func Open(stateDir string) (*Store, error) {
	dir := filepath.Join(stateDir, "keys")
	return &Store{dir: dir, seal: &sealer{dir: stateDir}}, os.MkdirAll(dir, 0o700)
}

func (s *Store) path(keyID string) (string, error) {
	if !keyIDRe.MatchString(keyID) {
		return "", errors.New("invalid keyId")
	}
	return filepath.Join(s.dir, keyID+".key"), nil
}

// Generate creates a new key. An existing keyId is never overwritten.
func (s *Store) Generate(keyID, algorithm string) (crypto.Signer, error) {
	p, err := s.path(keyID)
	if err != nil {
		return nil, err
	}
	if _, err := os.Stat(p); err == nil {
		return nil, fmt.Errorf("key %s already exists", keyID)
	}
	var key crypto.Signer
	switch algorithm {
	case "", "ECDSA_P256":
		key, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	case "ECDSA_P384":
		key, err = ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	case "RSA_2048":
		key, err = rsa.GenerateKey(rand.Reader, 2048)
	case "RSA_4096":
		key, err = rsa.GenerateKey(rand.Reader, 4096)
	default:
		return nil, fmt.Errorf("unsupported algorithm %q", algorithm)
	}
	if err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, err
	}
	return key, s.write(keyID, p, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

// PEM returns the stored key in PKCS#8 PEM form, and the parsed key.
func (s *Store) PEM(keyID string) ([]byte, crypto.Signer, error) {
	p, err := s.path(keyID)
	if err != nil {
		return nil, nil, err
	}
	data, err := s.read(keyID, p)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil, fmt.Errorf("key %s is not held by this substation", keyID)
		}
		return nil, nil, err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, nil, errors.New("stored key is corrupt")
	}
	k, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, nil, err
	}
	signer, ok := k.(crypto.Signer)
	if !ok {
		return nil, nil, errors.New("stored key is not a signing key")
	}
	return data, signer, nil
}

// KEK returns the substation's X25519 key-encryption key, creating it on first use.
// It is independent of the TLS identity, so client-certificate rotation never strands
// a key that was encrypted for this substation.
func (s *Store) KEK() (*ecdh.PrivateKey, error) {
	p := filepath.Join(filepath.Dir(s.dir), "kek.key")
	data, rerr := s.read("kek", p)
	if rerr != nil && !errors.Is(rerr, os.ErrNotExist) {
		return nil, rerr // never replace a KEK we merely failed to open
	}
	if rerr == nil {
		block, _ := pem.Decode(data)
		if block == nil {
			return nil, errors.New("kek.key is corrupt")
		}
		k, err := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err != nil {
			return nil, err
		}
		xk, ok := k.(*ecdh.PrivateKey)
		if !ok || xk.Curve() != ecdh.X25519() {
			return nil, errors.New("kek.key is not an X25519 key")
		}
		return xk, nil
	}
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(k)
	if err != nil {
		return nil, err
	}
	return k, s.write("kek", p, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

// Import stores a private key delivered by an IMPORT_KEY job. Existing keys are never
// overwritten. Returns the key algorithm.
func (s *Store) Import(keyID string, keyPEM []byte) (string, error) {
	p, err := s.path(keyID)
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(p); err == nil {
		return "", fmt.Errorf("key %s already exists", keyID)
	}
	block, _ := pem.Decode(keyPEM)
	if block == nil {
		return "", errors.New("imported key is not PEM")
	}
	var key any
	switch block.Type {
	case "PRIVATE KEY":
		key, err = x509.ParsePKCS8PrivateKey(block.Bytes)
	case "RSA PRIVATE KEY":
		key, err = x509.ParsePKCS1PrivateKey(block.Bytes)
	case "EC PRIVATE KEY":
		key, err = x509.ParseECPrivateKey(block.Bytes)
	default:
		return "", fmt.Errorf("unsupported key type %s", block.Type)
	}
	if err != nil {
		return "", fmt.Errorf("imported key does not parse: %w", err)
	}
	algo := ""
	switch k := key.(type) {
	case *rsa.PrivateKey:
		algo = fmt.Sprintf("RSA_%d", k.N.BitLen())
	case *ecdsa.PrivateKey:
		algo = "ECDSA_" + k.Curve.Params().Name
	default:
		return "", errors.New("only RSA and ECDSA keys can be imported")
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return "", err
	}
	return algo, s.write(keyID, p, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

// write seals plainPEM and stores it (0600, atomic).
func (s *Store) write(id, path string, plainPEM []byte) error {
	sealed, err := s.seal.seal(id, plainPEM)
	if err != nil {
		return err
	}
	return identity.WriteFileAtomic(path, sealed, 0o600)
}

// read returns the plaintext PEM; legacy plaintext files are sealed in place.
func (s *Store) read(id, path string) ([]byte, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	pt, legacy, err := s.seal.open(id, data)
	if err != nil {
		return nil, err
	}
	if legacy {
		_ = s.write(id, path, pt)
	}
	return pt, nil
}
