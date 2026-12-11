package executor

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"

	"github.com/clm-platform/protocol"
)

// importKey decrypts a private key that was encrypted for this substation's KEK and
// stores it under its keyId. The plaintext exists only in memory here and on disk (0600).
func (e *Executor) importKey(gatewayID string, p protocol.ImportKeyPayload, log Logger) (any, error) {
	if p.Scheme != protocol.ImportKeyScheme {
		return nil, fmt.Errorf("unsupported key wrapping scheme %q", p.Scheme)
	}
	kek, err := e.Keys.KEK()
	if err != nil {
		return nil, err
	}
	ephRaw, err1 := base64.StdEncoding.DecodeString(p.EphemeralPublicKey)
	nonce, err2 := base64.StdEncoding.DecodeString(p.Nonce)
	ct, err3 := base64.StdEncoding.DecodeString(p.Ciphertext)
	if err := errors.Join(err1, err2, err3); err != nil {
		return nil, fmt.Errorf("bad encoding: %w", err)
	}
	eph, err := ecdh.X25519().NewPublicKey(ephRaw)
	if err != nil {
		return nil, err
	}
	shared, err := kek.ECDH(eph)
	if err != nil {
		return nil, err
	}
	key := hkdfSHA256(shared, []byte(protocol.ImportKeyInfo(gatewayID, p.KeyID)), 32)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(nonce) != gcm.NonceSize() {
		return nil, errors.New("bad nonce")
	}
	plain, err := gcm.Open(nil, nonce, ct, []byte(p.KeyID))
	if err != nil {
		return nil, errors.New("key could not be decrypted (not encrypted for this substation, or tampered)")
	}
	defer func() {
		for i := range plain {
			plain[i] = 0
		}
	}()
	algo, err := e.Keys.Import(p.KeyID, plain)
	if err != nil {
		return nil, err
	}
	log("INFO", fmt.Sprintf("Imported private key %s (%s) into the local keystore", p.KeyID, algo))
	return protocol.ImportKeyResult{KeyID: p.KeyID, Algorithm: algo}, nil
}

// hkdfSHA256 is RFC 5869 HKDF with an all-zero salt.
func hkdfSHA256(ikm, info []byte, length int) []byte {
	ext := hmac.New(sha256.New, make([]byte, sha256.Size))
	ext.Write(ikm)
	prk := ext.Sum(nil)
	var out, t []byte
	for i := byte(1); len(out) < length; i++ {
		h := hmac.New(sha256.New, prk)
		h.Write(t)
		h.Write(info)
		h.Write([]byte{i})
		t = h.Sum(nil)
		out = append(out, t...)
	}
	return out[:length]
}
