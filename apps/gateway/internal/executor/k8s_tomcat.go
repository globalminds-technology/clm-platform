package executor

import (
	"bytes"
	"context"
	"crypto"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"github.com/clm-platform/gateway/internal/config"
	"github.com/clm-platform/protocol"
	pkcs12 "software.sslmate.com/src/go-pkcs12"
)

var dns1123 = regexp.MustCompile(`^[a-z0-9]([-a-z0-9]*[a-z0-9])?$`)

// tomcatKeystore builds the PKCS#12 keystore Tomcat reads (certificateKeystoreType
// PKCS12). The password is local configuration only.
func tomcatKeystore(profile config.Profile, key crypto.Signer, leaf *x509.Certificate, chain []*x509.Certificate) ([]byte, error) {
	if profile.KeystorePassword == "" {
		return nil, errors.New("TOMCAT needs keystorePassword in the substation config (or CLM_KEYSTORE_PASSWORD)")
	}
	return pkcs12.Modern.Encode(key, leaf, chain, profile.KeystorePassword)
}

// installKubernetes writes a kubernetes.io/tls secret with the local kubectl. The
// previous secret is kept in memory and put back if anything after the apply fails.
func (e *Executor) installKubernetes(ctx context.Context, profile config.Profile, p protocol.InstallCertPayload, certPEM, keyPEM []byte, fingerprint string, log Logger) (any, error) {
	ns, name := p.Namespace, p.SecretName
	if ns == "" {
		ns = "default"
	}
	if len(ns) > 63 || !dns1123.MatchString(ns) {
		return nil, fmt.Errorf("namespace %q is invalid", ns)
	}
	if name == "" || len(name) > 253 || !regexp.MustCompile(`^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$`).MatchString(name) {
		return nil, fmt.Errorf("secretName %q is invalid", name)
	}
	kubectl := profile.Kubectl
	if kubectl == "" {
		kubectl = "kubectl"
	}
	base := []string{}
	if profile.Kubeconfig != "" {
		base = append(base, "--kubeconfig", profile.Kubeconfig)
	}
	k := func(stdin []byte, args ...string) (string, error) {
		return runInput(ctx, stdin, kubectl, append(append([]string{}, base...), args...)...)
	}
	res := protocol.InstallCertResult{FingerprintSHA256: fingerprint}

	// Back up the current secret (if any).
	var prev map[string]any
	out, err := k(nil, "get", "secret", name, "-n", ns, "-o", "json")
	if err == nil {
		if err := json.Unmarshal([]byte(out), &prev); err != nil {
			return nil, fmt.Errorf("could not read the current secret: %w", err)
		}
		if t, _ := prev["type"].(string); t != "" && t != "kubernetes.io/tls" {
			return nil, fmt.Errorf("secret %s/%s exists with type %s; refusing to replace it", ns, name, t)
		}
		if md, ok := prev["metadata"].(map[string]any); ok {
			for _, f := range []string{"resourceVersion", "uid", "creationTimestamp", "managedFields", "generation"} {
				delete(md, f)
			}
		}
	} else if !strings.Contains(out, "NotFound") {
		return nil, fmt.Errorf("kubectl get secret failed: %v %s", err, out)
	}

	secret := map[string]any{
		"apiVersion": "v1", "kind": "Secret", "type": "kubernetes.io/tls",
		"metadata": map[string]any{
			"name": name, "namespace": ns,
			"labels":      map[string]string{"app.kubernetes.io/managed-by": "certflow"},
			"annotations": map[string]string{"certflow.io/fingerprint-sha256": fingerprint},
		},
		"data": map[string]string{
			"tls.crt": base64.StdEncoding.EncodeToString(certPEM),
			"tls.key": base64.StdEncoding.EncodeToString(keyPEM),
		},
	}
	doc, _ := json.Marshal(secret)
	if out, err := k(doc, "apply", "-f", "-"); err != nil {
		return nil, fmt.Errorf("kubectl apply failed (nothing changed): %v %s", err, out)
	}
	res.FilesWritten = []string{"secret/" + ns + "/" + name}
	log("INFO", fmt.Sprintf("secret %s/%s updated", ns, name))

	rollback := func(cause error) (any, error) {
		log("ERROR", "install failed, rolling back: "+cause.Error())
		if prev != nil {
			doc, _ := json.Marshal(prev)
			if out, err := k(doc, "replace", "-f", "-"); err != nil {
				log("ERROR", "restoring the previous secret failed: "+err.Error()+" "+out)
			} else {
				log("INFO", "previous secret restored")
			}
		} else if out, err := k(nil, "delete", "secret", name, "-n", ns); err != nil {
			log("ERROR", "removing the new secret failed: "+err.Error()+" "+out)
		}
		res.RolledBack = true
		if len(profile.Reload) > 0 {
			_, _ = run(ctx, profile.Reload)
		}
		return res, cause
	}

	// Optional local reload, e.g. ["kubectl","rollout","restart","deployment/web","-n","shop"].
	if len(profile.Reload) > 0 {
		if out, err := run(ctx, profile.Reload); err != nil {
			return rollback(fmt.Errorf("reload %q failed: %v %s", strings.Join(profile.Reload, " "), err, out))
		}
		res.Reloaded = true
	}
	if p.VerifyHost != "" {
		port := p.VerifyPort
		if port == 0 {
			port = 443
		}
		if err := verifyServed(ctx, p.VerifyHost, port, p.VerifyHost, fingerprint); err != nil {
			return rollback(err)
		}
		res.Verified = true
		log("INFO", fmt.Sprintf("verified: %s:%d serves the new certificate", p.VerifyHost, port))
	}
	return res, nil
}

// runInput runs argv (no shell) with stdin; used so secrets never appear in arguments.
func runInput(ctx context.Context, stdin []byte, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	var out bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &out
	err := cmd.Run()
	s := strings.TrimSpace(out.String())
	if len(s) > 200_000 {
		s = s[:200_000]
	}
	return s, err
}
