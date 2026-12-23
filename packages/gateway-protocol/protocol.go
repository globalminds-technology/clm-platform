// Package protocol defines the wire format between the CLM hub and substations.
//
// Transport: HTTPS with TLS 1.3. Every call except enrollment uses mutual TLS with
// the client certificate issued at enrollment. Substations only make outbound calls.
package protocol

import "encoding/json"

const (
	PathEnroll    = "/v2/enroll"
	PathPoll      = "/v2/poll"
	PathRotate    = "/v2/rotate-cert"
	PathJobPrefix = "/v2/jobs/" // + {id}/start | /events | /result
)

// Job kinds and types.
const (
	KindExecution   = "EXECUTION"
	KindDiscovery   = "DISCOVERY"
	KindMaintenance = "MAINTENANCE"

	TypeGenerateCSR   = "GENERATE_CSR"
	TypeInstallCert   = "INSTALL_CERT"
	TypeScanNetwork   = "SCAN_NETWORK"
	TypeScanFiles     = "SCAN_FILES"
	TypeHTTP01Publish = "HTTP01_PUBLISH"
	TypeHTTP01Cleanup = "HTTP01_CLEANUP"
	TypeUpgradeAgent  = "UPGRADE_AGENT"
	TypeImportKey     = "IMPORT_KEY"
)

type EnrollRequest struct {
	Token    string `json:"token"`
	CSRPem   string `json:"csrPem"`
	Hostname string `json:"hostname"`
	IP       string `json:"ip"`
	Version  string `json:"version"`
	OS       string `json:"os"`
}

type EnrollResponse struct {
	GatewayID           string `json:"gatewayId"`
	TenantID            string `json:"tenantId"`
	ClientCertPem       string `json:"clientCertPem"`
	CACertPem           string `json:"caCertPem"`
	JobSigningPublicKey string `json:"jobSigningPublicKey"` // base64 Ed25519 public key; pinned by the substation
	PollIntervalSec     int    `json:"pollIntervalSec"`
}

type RotateRequest struct {
	CSRPem string `json:"csrPem"`
}

type RotateResponse struct {
	ClientCertPem string `json:"clientCertPem"`
	CACertPem     string `json:"caCertPem"`
}

type Metrics struct {
	CPUPercent     float64 `json:"cpuPercent"`
	MemoryMB       float64 `json:"memoryMb"`
	UptimeSec      int64   `json:"uptimeSec"`
	CachedJobs     int     `json:"cachedJobs"`
	PendingResults int     `json:"pendingResults"`
}

type PollRequest struct {
	Version      string   `json:"version"`
	Hostname     string   `json:"hostname"`
	IP           string   `json:"ip"`
	OS           string   `json:"os"`
	Metrics      Metrics  `json:"metrics"`
	CachedJobIDs []string `json:"cachedJobIds"` // jobs already held locally; not re-sent
	// KEKPublicKey is the substation's X25519 key-encryption public key (base64, 32 bytes).
	// Imported private keys are encrypted to it so only this substation can read them.
	KEKPublicKey string `json:"kekPublicKey,omitempty"`
}

type PollResponse struct {
	ServerTime       string      `json:"serverTime"`
	Jobs             []SignedJob `json:"jobs"`
	RevokedJobIDs    []string    `json:"revokedJobIds"` // cancelled or expired: drop from the local cache
	NextPollAfterSec int         `json:"nextPollAfterSec"`
	CertRenewAfter   string      `json:"certRenewAfter,omitempty"`
}

// SignedJob is a job as delivered to a substation. Payload is the exact JSON text
// that was hashed and signed; it must be verified before it is parsed.
type SignedJob struct {
	ID            string `json:"id"`
	GatewayID     string `json:"gatewayId"`
	TenantID      string `json:"tenantId"`
	Kind          string `json:"kind"`
	Type          string `json:"type"`
	NotBefore     string `json:"notBefore"` // RFC 3339, UTC
	ExpiresAt     string `json:"expiresAt"` // RFC 3339, UTC
	Payload       string `json:"payload"`
	PayloadSHA256 string `json:"payloadSha256"`
	Signature     string `json:"signature"` // base64 Ed25519 over CanonicalEnvelope
}

type JobEvent struct {
	Level   string `json:"level"` // INFO | WARN | ERROR
	Message string `json:"message"`
}

type JobResult struct {
	Status string          `json:"status"` // COMPLETED | FAILED
	Result json.RawMessage `json:"result,omitempty"`
	Error  string          `json:"error,omitempty"`
}

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

type GenerateCSRPayload struct {
	KeyID      string   `json:"keyId"`
	Algorithm  string   `json:"algorithm"` // ECDSA_P256 | ECDSA_P384 | RSA_2048 | RSA_4096
	CommonName string   `json:"commonName"`
	SANs       []string `json:"sans"`
}

type GenerateCSRResult struct {
	KeyID  string `json:"keyId"`
	CSRPem string `json:"csrPem"`
}

// InstallCertPayload installs a certificate whose private key is already held by the
// substation (KeyID from an earlier GENERATE_CSR). Keys never travel through the hub.
type InstallCertPayload struct {
	// FILE | NGINX | APACHE | POSTGRESQL | MONGODB | HAPROXY | TOMCAT | KUBERNETES |
	// IIS | WINDOWS_STORE | MSSQL
	Profile        string `json:"profile"`
	CertificatePem string `json:"certificatePem"`
	ChainPem       string `json:"chainPem,omitempty"`
	KeyID          string `json:"keyId"`
	CertPath       string `json:"certPath"`
	KeyPath        string `json:"keyPath"`
	ChainPath      string `json:"chainPath,omitempty"`
	// Combined key+cert PEM file (MongoDB style). Optional.
	BundlePath string `json:"bundlePath,omitempty"`
	FileMode   string `json:"fileMode,omitempty"` // octal, default 0640 (key: 0600)
	// Optional post-install check: TLS handshake must serve this certificate.
	VerifyHost string `json:"verifyHost,omitempty"`
	VerifyPort int    `json:"verifyPort,omitempty"`

	// NGINX: write an HTTPS server block (and an http->https redirect) for the certificate's
	// names, unless the local nginx config already serves them. Failures here never block
	// the install; the result carries a note instead.
	ConfigureWebServer bool `json:"configureWebServer,omitempty"`
	// With VerifyHost: when true a failed check does not roll the install back; it is
	// reported in the result (VerifyNote) instead.
	VerifySoft bool `json:"verifySoft,omitempty"`

	// Windows targets. The certificate is imported into LocalMachine\<StoreName>
	// (default "My") with a non-exportable private key.
	StoreName   string `json:"storeName,omitempty"`
	Site        string `json:"site,omitempty"`        // IIS site name
	HostHeader  string `json:"hostHeader,omitempty"`  // IIS SNI host name (empty = IP binding)
	BindingIP   string `json:"bindingIp,omitempty"`   // IIS binding IP, default "*"
	BindingPort int    `json:"bindingPort,omitempty"` // IIS binding port, default 443
	SQLInstance string `json:"sqlInstance,omitempty"` // MS SQL instance, default MSSQLSERVER

	// TOMCAT: PKCS#12 keystore written to KeystorePath (Tomcat uses its only key entry).
	// The keystore password comes from the substation's local config, never from the job.
	KeystorePath string `json:"keystorePath,omitempty"`

	// KUBERNETES: TLS secret Namespace/SecretName, applied with the local kubectl.
	Namespace  string `json:"namespace,omitempty"`
	SecretName string `json:"secretName,omitempty"`
}

type InstallCertResult struct {
	FingerprintSHA256 string   `json:"fingerprintSha256"`
	FilesWritten      []string `json:"filesWritten"`
	Reloaded          bool     `json:"reloaded"`
	Verified          bool     `json:"verified"`
	RolledBack        bool     `json:"rolledBack"`
	// Web server set-up: whether a server block was written, and a plain-words note
	// (for example "existing config already serves this name").
	WebServerConfigured bool   `json:"webServerConfigured,omitempty"`
	WebServerNote       string `json:"webServerNote,omitempty"`
	// Why the HTTPS check did not pass (only set for VerifySoft checks).
	VerifyNote string `json:"verifyNote,omitempty"`
	// Windows targets: thumbprint of the certificate now in use, and the one before.
	Thumbprint         string `json:"thumbprint,omitempty"`
	PreviousThumbprint string `json:"previousThumbprint,omitempty"`
}

type ScanNetworkPayload struct {
	Targets   []string `json:"targets"` // host:port; port defaults to 443
	TimeoutMs int      `json:"timeoutMs,omitempty"`
}

type ScanFilesPayload struct {
	Paths []string `json:"paths"` // files or directories
}

type DiscoveredCertificate struct {
	Source            string   `json:"source"` // host:port or file path
	Domain            string   `json:"domain"`
	SANs              []string `json:"sans"`
	Issuer            string   `json:"issuer"`
	SerialNumber      string   `json:"serialNumber"`
	FingerprintSHA256 string   `json:"fingerprintSha256"`
	KeyAlgorithm      string   `json:"keyAlgorithm"`
	NotBefore         string   `json:"notBefore"`
	NotAfter          string   `json:"notAfter"`
}

type DiscoveryResult struct {
	Certificates []DiscoveredCertificate `json:"certificates"`
	Errors       []string                `json:"errors,omitempty"`
}

type HTTP01Payload struct {
	Webroot          string `json:"webroot"`
	Token            string `json:"token"`
	KeyAuthorization string `json:"keyAuthorization,omitempty"`
}

type UpgradePayload struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	SHA256  string `json:"sha256"`
}

// ImportKeyPayload delivers a private key (manual import) encrypted for one substation:
// X25519(ephemeral, substation KEK) -> HKDF-SHA256 (info = ImportKeyInfo) -> AES-256-GCM,
// additional data = KeyID. The control plane and the hub never hold the plaintext key.
type ImportKeyPayload struct {
	KeyID              string `json:"keyId"`
	Scheme             string `json:"scheme"` // "X25519-HKDF-SHA256-A256GCM"
	EphemeralPublicKey string `json:"ephemeralPublicKey"`
	Nonce              string `json:"nonce"`
	Ciphertext         string `json:"ciphertext"`
}

type ImportKeyResult struct {
	KeyID     string `json:"keyId"`
	Algorithm string `json:"algorithm"`
}

const ImportKeyScheme = "X25519-HKDF-SHA256-A256GCM"

// ImportKeyInfo is the HKDF info string; it binds the key to the gateway and key id.
func ImportKeyInfo(gatewayID, keyID string) string {
	return "clm-import-key-v1|" + gatewayID + "|" + keyID
}
