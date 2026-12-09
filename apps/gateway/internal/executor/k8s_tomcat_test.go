package executor

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"math/big"
	"testing"
	"time"

	"github.com/clm-platform/gateway/internal/config"
	pkcs12 "software.sslmate.com/src/go-pkcs12"
)

func TestTomcatKeystore(t *testing.T) {
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "app.example.com"}, NotBefore: time.Now(), NotAfter: time.Now().Add(time.Hour)}
	der, _ := x509.CreateCertificate(rand.Reader, tpl, tpl, &k.PublicKey, k)
	leaf, _ := x509.ParseCertificate(der)
	if _, err := tomcatKeystore(config.Profile{}, k, leaf, nil); err == nil {
		t.Fatal("keystore built without a configured password")
	}
	ks, err := tomcatKeystore(config.Profile{KeystorePassword: "s3cret-pass"}, k, leaf, nil)
	if err != nil {
		t.Fatal(err)
	}
	key, cert, _, err := pkcs12.DecodeChain(ks, "s3cret-pass")
	if err != nil || cert.Subject.CommonName != "app.example.com" || !key.(*ecdsa.PrivateKey).Equal(k) {
		t.Fatalf("keystore does not round-trip: %v", err)
	}
	if thumbprint(leaf) == "" || len(thumbprint(leaf)) != 40 {
		t.Fatal("bad thumbprint")
	}
}

func TestWindowsFieldValidation(t *testing.T) {
	for _, bad := range []string{"site'; rm", "a\nb", ""} {
		if siteRe.MatchString(bad) {
			t.Fatalf("site %q accepted", bad)
		}
	}
	for _, ok := range []string{"Default Web Site", "shop.example.com"} {
		if !siteRe.MatchString(ok) {
			t.Fatalf("site %q rejected", ok)
		}
	}
	if instanceRe.MatchString("SQL'X") || !instanceRe.MatchString("SQLEXPRESS") {
		t.Fatal("instance validation")
	}
	if hostRe.MatchString("a b.com") || !hostRe.MatchString("*.example.com") {
		t.Fatal("host validation")
	}
}
