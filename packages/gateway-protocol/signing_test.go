package protocol

import (
	"crypto/ed25519"
	"testing"
	"time"
)

func testJob() *SignedJob {
	payload := `{"targets": ["example.com:443"]}`
	return &SignedJob{
		ID: "job-1", GatewayID: "gw-1", TenantID: "t-1", Kind: KindDiscovery, Type: TypeScanNetwork,
		NotBefore: FormatTime(time.Unix(1000, 0)), ExpiresAt: FormatTime(time.Unix(2000, 0)),
		Payload: payload, PayloadSHA256: PayloadHash(payload),
	}
}

func TestSignVerify(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	j := testJob()
	Sign(priv, j)
	if err := Verify(pub, j, "gw-1"); err != nil {
		t.Fatalf("valid job rejected: %v", err)
	}
}

func TestTamperingIsDetected(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	otherPub, _, _ := ed25519.GenerateKey(nil)
	cases := map[string]func(j *SignedJob) (ed25519.PublicKey, string){
		"payload changed": func(j *SignedJob) (ed25519.PublicKey, string) {
			j.Payload = `{"targets":["evil:443"]}`
			return pub, "gw-1"
		},
		"payload+hash changed": func(j *SignedJob) (ed25519.PublicKey, string) {
			j.Payload = `{}`
			j.PayloadSHA256 = PayloadHash(`{}`)
			return pub, "gw-1"
		},
		"expiry extended": func(j *SignedJob) (ed25519.PublicKey, string) {
			j.ExpiresAt = FormatTime(time.Unix(9e9, 0))
			return pub, "gw-1"
		},
		"type changed":         func(j *SignedJob) (ed25519.PublicKey, string) { j.Type = TypeUpgradeAgent; return pub, "gw-1" },
		"replayed to other gw": func(j *SignedJob) (ed25519.PublicKey, string) { return pub, "gw-2" },
		"wrong hub key":        func(j *SignedJob) (ed25519.PublicKey, string) { return otherPub, "gw-1" },
	}
	for name, mutate := range cases {
		j := testJob()
		Sign(priv, j)
		key, gw := mutate(j)
		if err := Verify(key, j, gw); err == nil {
			t.Errorf("%s: tampered job accepted", name)
		}
	}
}
