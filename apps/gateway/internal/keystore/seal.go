package keystore

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"github.com/clm-platform/gateway/internal/identity"
)

// Private keys are stored sealed: AES-256-GCM under a 32-byte master key, with the
// key id as associated data (a sealed file cannot be swapped for another id).
//
// Master key sources, first found wins:
//  1. systemd credential "clm-master-key" ($CREDENTIALS_DIRECTORY), which the Linux
//     installer creates with systemd-creds (TPM2-bound when the host has a TPM);
//  2. <state>/master.key, protected by DPAPI (machine scope) on Windows, or a 0600
//     file elsewhere. Created on first use.
//
// Keys written by older versions (plain PKCS#8 PEM) are still read and are sealed
// the next time they are read.
const sealedType = "CLM SEALED PRIVATE KEY"

type sealer struct {
	once sync.Once
	aead cipher.AEAD
	err  error
	dir  string // state dir
}

func (s *sealer) init() {
	s.once.Do(func() {
		mk, err := loadMasterKey(s.dir)
		if err != nil {
			s.err = fmt.Errorf("key protection: %w", err)
			return
		}
		block, err := aes.NewCipher(mk)
		if err != nil {
			s.err = err
			return
		}
		s.aead, s.err = cipher.NewGCM(block)
	})
}

// MasterKeySource reports where the master key comes from (for the startup log).
func MasterKeySource(stateDir string) string {
	if d := os.Getenv("CREDENTIALS_DIRECTORY"); d != "" {
		if _, err := os.Stat(filepath.Join(d, "clm-master-key")); err == nil {
			return "systemd credential"
		}
	}
	return masterFileProtection
}

func loadMasterKey(stateDir string) ([]byte, error) {
	if d := os.Getenv("CREDENTIALS_DIRECTORY"); d != "" {
		if b, err := os.ReadFile(filepath.Join(d, "clm-master-key")); err == nil {
			if len(b) < 32 {
				return nil, errors.New("systemd credential clm-master-key is shorter than 32 bytes")
			}
			return b[:32], nil
		}
	}
	p := filepath.Join(stateDir, "master.key")
	if blob, err := os.ReadFile(p); err == nil {
		mk, err := unprotectMaster(blob)
		if err != nil {
			return nil, fmt.Errorf("master.key cannot be opened on this host: %w", err)
		}
		if len(mk) != 32 {
			return nil, errors.New("master.key is corrupt")
		}
		return mk, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	mk := make([]byte, 32)
	if _, err := rand.Read(mk); err != nil {
		return nil, err
	}
	blob, err := protectMaster(mk)
	if err != nil {
		return nil, err
	}
	return mk, identity.WriteFileAtomic(p, blob, 0o600)
}

func (s *sealer) seal(id string, plainPEM []byte) ([]byte, error) {
	s.init()
	if s.err != nil {
		return nil, s.err
	}
	nonce := make([]byte, s.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	ct := s.aead.Seal(nonce, nonce, plainPEM, []byte(id))
	return pem.EncodeToMemory(&pem.Block{Type: sealedType, Headers: map[string]string{"Alg": "AES-256-GCM", "Key-Id": id}, Bytes: ct}), nil
}

// open returns the plaintext PEM and whether the file was stored unsealed.
func (s *sealer) open(id string, data []byte) ([]byte, bool, error) {
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, false, errors.New("stored key is corrupt")
	}
	if block.Type != sealedType {
		return data, true, nil // legacy plaintext
	}
	s.init()
	if s.err != nil {
		return nil, false, s.err
	}
	n := s.aead.NonceSize()
	if len(block.Bytes) < n {
		return nil, false, errors.New("stored key is corrupt")
	}
	pt, err := s.aead.Open(nil, block.Bytes[:n], block.Bytes[n:], []byte(id))
	if err != nil {
		return nil, false, errors.New("stored key cannot be decrypted (wrong master key or tampered file)")
	}
	return pt, false, nil
}
