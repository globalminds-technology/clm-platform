package executor

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const nginxConfDir = "/etc/nginx/conf.d"

var (
	safeName = regexp.MustCompile(`^[A-Za-z0-9*][A-Za-z0-9*.-]*$`)
	safePath = regexp.MustCompile(`^/[A-Za-z0-9._/-]+$`)
)

// nginxServerBlock renders the HTTPS server plus an http->https redirect for the given names.
// Names and paths must already be validated (see planNginxConfig).
func nginxServerBlock(names []string, certPath, keyPath, docRoot string) string {
	sn := strings.Join(names, " ")
	var b strings.Builder
	b.WriteString("# Managed by CertFlow. This file is rewritten on every certificate install.\n")
	b.WriteString("# To use your own server block instead, remove this file and point your block at the same certificate paths.\n")
	fmt.Fprintf(&b, "server {\n    listen 80;\n    server_name %s;\n    return 301 https://$host$request_uri;\n}\n\n", sn)
	fmt.Fprintf(&b, "server {\n    listen 443 ssl;\n    server_name %s;\n    ssl_certificate %s;\n    ssl_certificate_key %s;\n    ssl_protocols TLSv1.2 TLSv1.3;\n    root %s;\n}\n", sn, certPath, keyPath, docRoot)
	return b.String()
}

// nginxConfName is the file this certificate's block lives in.
func nginxConfName(primary string) string {
	return "clm-" + strings.NewReplacer("*", "wildcard", ".", "-").Replace(strings.ToLower(primary)) + ".conf"
}

// otherConfigServes reports whether any nginx config OTHER than ownFile already names one of
// the hosts in a server_name directive. dump is the output of `nginx -T`.
func otherConfigServes(dump, ownFile string, names []string) bool {
	const marker = "# configuration file "
	for _, section := range strings.Split(dump, marker) {
		if strings.HasPrefix(section, ownFile+":") {
			continue
		}
		for _, line := range strings.Split(section, "\n") {
			l := strings.TrimSpace(line)
			if !strings.HasPrefix(l, "server_name") {
				continue
			}
			for _, f := range strings.Fields(strings.TrimSuffix(strings.TrimPrefix(l, "server_name"), ";")) {
				for _, n := range names {
					if strings.EqualFold(f, n) {
						return true
					}
				}
			}
		}
	}
	return false
}

// planNginxConfig decides what to write. It returns the file path and content, or a plain-words
// reason why nothing should be written (never an error: this step must not block an install).
func planNginxConfig(names []string, certPath, keyPath, chainPath string, dump string, docRootExists func(string) bool, confDirExists bool) (path, content, skip string) {
	if len(names) == 0 {
		return "", "", "the certificate has no host names"
	}
	for _, n := range names {
		if !safeName.MatchString(n) {
			return "", "", fmt.Sprintf("name %q is not safe to write into a config file", n)
		}
	}
	if !safePath.MatchString(certPath) || !safePath.MatchString(keyPath) {
		return "", "", "certificate paths contain characters that are not allowed in a config file"
	}
	if chainPath != "" {
		return "", "", "a separate chain file is used; add the server block yourself"
	}
	if !confDirExists {
		return "", "", nginxConfDir + " does not exist on this server"
	}
	file := filepath.ToSlash(filepath.Join(nginxConfDir, nginxConfName(names[0])))
	if otherConfigServes(dump, file, names) {
		return "", "", "your existing nginx config already serves this name, so it was left unchanged. It must use " + certPath + " and " + keyPath
	}
	root := "/usr/share/nginx/html"
	if !docRootExists(root) {
		root = "/var/www/html"
	}
	return file, nginxServerBlock(names, certPath, keyPath, root), ""
}

// webNames returns the host names to serve: the certificate's DNS names, or its common name.
func webNames(dns []string, cn string) []string {
	seen := map[string]bool{}
	var out []string
	for _, n := range append(append([]string{}, dns...), cn) {
		n = strings.ToLower(strings.TrimSpace(n))
		if n != "" && !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	return out
}

func dirExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// runFull is like run but keeps the whole output (nginx -T can be long).
func runFull(ctx context.Context, argv []string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, argv[0], argv[1:]...).CombinedOutput()
	return string(out), err
}

// nginxDump returns `nginx -T` output, or "" when it cannot be read.
func nginxDump(ctx context.Context) string {
	out, err := runFull(ctx, []string{"nginx", "-T"})
	if err != nil {
		return ""
	}
	return out
}
