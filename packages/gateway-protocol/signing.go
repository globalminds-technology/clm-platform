package protocol

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
)

// CanonicalEnvelope is the exact byte string that is signed for a job. It binds the
// payload hash to the job id, the target gateway and tenant, and the execution window,
// so a signed job cannot be replayed to another substation or outside its window.
func CanonicalEnvelope(j *SignedJob) []byte {
	return []byte(strings.Join([]string{
		"clm-job-v1",
		j.ID,
		j.GatewayID,
		j.TenantID,
		j.Kind,
		j.Type,
		j.NotBefore,
		j.ExpiresAt,
		j.PayloadSHA256,
	}, "\n"))
}

func PayloadHash(payload string) string {
	sum := sha256.Sum256([]byte(payload))
	return hex.EncodeToString(sum[:])
}

func Sign(key ed25519.PrivateKey, j *SignedJob) {
	j.Signature = base64.StdEncoding.EncodeToString(ed25519.Sign(key, CanonicalEnvelope(j)))
}

var (
	ErrBadSignature  = errors.New("job signature is invalid")
	ErrPayloadHash   = errors.New("job payload does not match its hash")
	ErrWrongGateway  = errors.New("job is addressed to a different gateway")
	ErrJobExpired    = errors.New("job has expired")
	ErrMalformedTime = errors.New("job has a malformed time window")
)

// Verify checks the payload hash, the signature and the addressee. It does not check
// the time window; use CheckWindow at execution time.
func Verify(pub ed25519.PublicKey, j *SignedJob, gatewayID string) error {
	if PayloadHash(j.Payload) != j.PayloadSHA256 {
		return ErrPayloadHash
	}
	sig, err := base64.StdEncoding.DecodeString(j.Signature)
	if err != nil || !ed25519.Verify(pub, CanonicalEnvelope(j), sig) {
		return ErrBadSignature
	}
	if j.GatewayID != gatewayID {
		return ErrWrongGateway
	}
	return nil
}

// Window parses notBefore/expiresAt.
func Window(j *SignedJob) (notBefore, expiresAt time.Time, err error) {
	notBefore, err = time.Parse(time.RFC3339Nano, j.NotBefore)
	if err != nil {
		return notBefore, expiresAt, fmt.Errorf("%w: notBefore", ErrMalformedTime)
	}
	expiresAt, err = time.Parse(time.RFC3339Nano, j.ExpiresAt)
	if err != nil {
		return notBefore, expiresAt, fmt.Errorf("%w: expiresAt", ErrMalformedTime)
	}
	return notBefore, expiresAt, nil
}

// FormatTime is the single time format used in signed envelopes.
func FormatTime(t time.Time) string {
	return t.UTC().Format(time.RFC3339Nano)
}
