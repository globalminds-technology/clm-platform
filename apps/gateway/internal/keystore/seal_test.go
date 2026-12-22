package keystore

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"os"
	"path/filepath"
	"testing"
)

func TestSealedKeysAndLegacyMigration(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Generate("k1", "ECDSA_P256"); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "keys", "k1.key"))
	if !bytes.Contains(raw, []byte(sealedType)) || bytes.Contains(raw, []byte("BEGIN PRIVATE KEY")) {
		t.Fatalf("key stored unsealed:\n%s", raw)
	}
	if _, _, err := s.PEM("k1"); err != nil {
		t.Fatal(err)
	}
	// A sealed file cannot be used under another key id.
	_ = os.WriteFile(filepath.Join(dir, "keys", "k2.key"), raw, 0o600)
	if _, _, err := s.PEM("k2"); err == nil {
		t.Fatal("sealed key accepted under a different id")
	}
	// Legacy plaintext keys still load and get sealed.
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKCS8PrivateKey(k)
	_ = os.WriteFile(filepath.Join(dir, "keys", "old.key"), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), 0o600)
	if _, signer, err := s.PEM("old"); err != nil || !signer.Public().(*ecdsa.PublicKey).Equal(&k.PublicKey) {
		t.Fatalf("legacy key: %v", err)
	}
	raw, _ = os.ReadFile(filepath.Join(dir, "keys", "old.key"))
	if !bytes.Contains(raw, []byte(sealedType)) {
		t.Fatal("legacy key was not sealed after reading")
	}
	// A fresh store on the same dir (same master key) reads it; KEK survives too.
	kek1, err := s.KEK()
	if err != nil {
		t.Fatal(err)
	}
	s2, _ := Open(dir)
	kek2, err := s2.KEK()
	if err != nil || !kek1.Equal(kek2) {
		t.Fatalf("KEK not stable: %v", err)
	}
	// Losing the master key must not silently replace the KEK.
	_ = os.Remove(filepath.Join(dir, "master.key"))
	s3, _ := Open(dir)
	if _, err := s3.KEK(); err == nil {
		t.Fatal("KEK replaced after master key loss")
	}
}
