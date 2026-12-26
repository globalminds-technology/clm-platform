package executor

import (
	"crypto/x509"
	"crypto/x509/pkix"
	"testing"
)

func TestSiteNameFallsBackToSANs(t *testing.T) {
	cases := []struct {
		cn   string
		sans []string
		want string
	}{
		{"a.example.com", []string{"b.example.com"}, "a.example.com"},
		{"", []string{"*.example.com", "b.example.com"}, "b.example.com"},
		{"", []string{"*.example.com"}, "*.example.com"},
		{"", nil, ""},
	}
	for _, c := range cases {
		if got := siteName(&x509.Certificate{Subject: pkix.Name{CommonName: c.cn}, DNSNames: c.sans}); got != c.want {
			t.Errorf("siteName(%q, %v) = %q, want %q", c.cn, c.sans, got, c.want)
		}
	}
}
