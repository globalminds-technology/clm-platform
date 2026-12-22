// Package pki issues substation client certificates and holds the job signing key.
package pki

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"os"
	"time"
)

type Authority struct {
	CACert     *x509.Certificate
	CACertPEM  []byte
	caKey      crypto.Signer
	SigningKey ed25519.PrivateKey
}

func Load(caCertFile, caKeyFile, signingKeyFile string) (*Authority, error) {
	certPEM, err := os.ReadFile(caCertFile)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(certPEM)
	if block == nil {
		return nil, errors.New("CA certificate: no PEM block")
	}
	caCert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return nil, fmt.Errorf("CA certificate: %w", err)
	}
	caKey, err := loadSigner(caKeyFile)
	if err != nil {
		return nil, fmt.Errorf("CA key: %w", err)
	}
	sk, err := loadSigner(signingKeyFile)
	if err != nil {
		return nil, fmt.Errorf("job signing key: %w", err)
	}
	edKey, ok := sk.(ed25519.PrivateKey)
	if !ok {
		return nil, errors.New("job signing key must be Ed25519")
	}
	return &Authority{CACert: caCert, CACertPEM: certPEM, caKey: caKey, SigningKey: edKey}, nil
}

func loadSigner(file string) (crypto.Signer, error) {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, errors.New("no PEM block")
	}
	key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		if ec, err2 := x509.ParseECPrivateKey(block.Bytes); err2 == nil {
			return ec, nil
		}
		return nil, err
	}
	s, ok := key.(crypto.Signer)
	if !ok {
		return nil, errors.New("unsupported key type")
	}
	return s, nil
}

func (a *Authority) SigningPublicKey() ed25519.PublicKey {
	return a.SigningKey.Public().(ed25519.PublicKey)
}

// IssueClientCert validates a substation CSR and issues a client-auth certificate.
// Subject and validity are set by the hub; nothing from the CSR subject is trusted.
func (a *Authority) IssueClientCert(csrPEM, gatewayID, tenantID string, ttl time.Duration) (*x509.Certificate, []byte, error) {
	block, _ := pem.Decode([]byte(csrPEM))
	if block == nil || block.Type != "CERTIFICATE REQUEST" {
		return nil, nil, errors.New("csrPem is not a PEM certificate request")
	}
	csr, err := x509.ParseCertificateRequest(block.Bytes)
	if err != nil {
		return nil, nil, fmt.Errorf("invalid CSR: %w", err)
	}
	if err := csr.CheckSignature(); err != nil {
		return nil, nil, fmt.Errorf("CSR signature invalid: %w", err)
	}
	switch k := csr.PublicKey.(type) {
	case *ecdsa.PublicKey:
		if k.Curve != elliptic.P256() && k.Curve != elliptic.P384() {
			return nil, nil, errors.New("CSR key must be ECDSA P-256/P-384 or Ed25519")
		}
	case ed25519.PublicKey:
	default:
		return nil, nil, errors.New("CSR key must be ECDSA P-256/P-384 or Ed25519")
	}

	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 127))
	if err != nil {
		return nil, nil, err
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:         gatewayID,
			Organization:       []string{tenantID},
			OrganizationalUnit: []string{"clm-substation"},
		},
		NotBefore:             now.Add(-5 * time.Minute),
		NotAfter:              now.Add(ttl),
		KeyUsage:              x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth},
		BasicConstraintsValid: true,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, a.CACert, csr.PublicKey, a.caKey)
	if err != nil {
		return nil, nil, err
	}
	cert, _ := x509.ParseCertificate(der)
	return cert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), nil
}

func Fingerprint(cert *x509.Certificate) string {
	sum := sha256.Sum256(cert.Raw)
	return hex.EncodeToString(sum[:])
}

func SerialHex(cert *x509.Certificate) string {
	return hex.EncodeToString(cert.SerialNumber.Bytes())
}
