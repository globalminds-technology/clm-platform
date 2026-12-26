package executor

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
)

// Folders Apache reads every *.conf from: Red Hat family first, then Debian/Ubuntu. A plain file in
// either one is enough (no a2ensite step).
var apacheConfDirs = []string{"/etc/httpd/conf.d", "/etc/apache2/conf-enabled"}

// apacheVirtualHosts renders an http->https redirect and an HTTPS virtual host.
// Names and paths must already be validated (see planApacheConfig).
func apacheVirtualHosts(serverName string, aliases []string, certPath, keyPath, chainPath, docRoot string) string {
	alias := ""
	if len(aliases) > 0 {
		alias = "    ServerAlias " + strings.Join(aliases, " ") + "\n"
	}
	var b strings.Builder
	b.WriteString("# Managed by CertFlow. This file is rewritten on every certificate install.\n")
	b.WriteString("# To use your own virtual host instead, remove this file and point yours at the same certificate paths.\n")
	fmt.Fprintf(&b, "<VirtualHost *:80>\n    ServerName %s\n%s    Redirect permanent / https://%s/\n</VirtualHost>\n\n", serverName, alias, serverName)
	fmt.Fprintf(&b, "<VirtualHost *:443>\n    ServerName %s\n%s    SSLEngine on\n    SSLCertificateFile %s\n    SSLCertificateKeyFile %s\n", serverName, alias, certPath, keyPath)
	if chainPath != "" {
		fmt.Fprintf(&b, "    SSLCertificateChainFile %s\n", chainPath)
	}
	fmt.Fprintf(&b, "    DocumentRoot %s\n</VirtualHost>\n", docRoot)
	return b.String()
}

// apacheServes reports whether Apache already has a virtual host (outside ownFile) for one of the
// names. status is the output of `apachectl -S`, whose lines look like
//
//	port 443 namevhost shop.example.com (/etc/httpd/conf.d/shop.conf:1)
//	                 alias www.example.com
func apacheServes(status, ownFile string, names []string) bool {
	owned := false // alias lines belong to the namevhost line above them
	for _, line := range strings.Split(status, "\n") {
		f := strings.Fields(line)
		for i, w := range f {
			if w == "namevhost" {
				owned = strings.Contains(line, ownFile+":")
			}
			if (w == "namevhost" || w == "alias") && i+1 < len(f) && !owned {
				for _, n := range names {
					if strings.EqualFold(f[i+1], n) {
						return true
					}
				}
			}
		}
	}
	return false
}

// planApacheConfig decides what to write. Like the nginx version it never errors: it returns the
// file and content, or a plain-words reason why nothing should be written.
//
//	confDir: the Apache config folder found on this host ("" when none)
//	modules: output of `apachectl -M` ("" when it could not be read)
func planApacheConfig(names []string, certPath, keyPath, chainPath, status, modules, confDir string) (path, content, skip string) {
	if len(names) == 0 {
		return "", "", "the certificate has no host names"
	}
	for _, n := range names {
		if !safeName.MatchString(n) {
			return "", "", fmt.Sprintf("name %q is not safe to write into a config file", n)
		}
	}
	for _, p := range []string{certPath, keyPath, chainPath} {
		if p != "" && !safePath.MatchString(p) {
			return "", "", "certificate paths contain characters that are not allowed in a config file"
		}
	}
	if confDir == "" {
		return "", "", "no Apache config folder was found (looked for " + strings.Join(apacheConfDirs, " and ") + ")"
	}
	if modules == "" {
		return "", "", "could not read Apache's module list (apachectl -M or httpd -M)"
	}
	if !strings.Contains(modules, "ssl_module") {
		return "", "", "Apache's SSL module is not enabled. Install it (mod_ssl on Red Hat and Amazon Linux, or run a2enmod ssl on Debian and Ubuntu), then renew again"
	}
	// ServerName cannot be a wildcard; wildcard names become aliases.
	var serverName string
	var aliases []string
	for _, n := range names {
		if serverName == "" && !strings.HasPrefix(n, "*") {
			serverName = n
		} else {
			aliases = append(aliases, n)
		}
	}
	if serverName == "" {
		return "", "", "a wildcard-only certificate needs your own virtual host (Apache needs one real server name)"
	}
	file := filepath.ToSlash(filepath.Join(confDir, nginxConfName(names[0])))
	if apacheServes(status, file, names) {
		return "", "", "your existing Apache config already serves this name, so it was left unchanged. It must use " + certPath + " and " + keyPath
	}
	return file, apacheVirtualHosts(serverName, aliases, certPath, keyPath, chainPath, "/var/www/html"), ""
}

// remapApachePath moves the Debian default certificate folder to the Red Hat one when this host
// is Red Hat family (has /etc/httpd but no /etc/apache2). The backend does not know the OS, so
// it always sends the Debian default.
func remapApachePath(p string, debian, redhat bool) string {
	if redhat && !debian && strings.HasPrefix(p, "/etc/apache2/ssl/") {
		return "/etc/httpd/ssl/" + strings.TrimPrefix(p, "/etc/apache2/ssl/")
	}
	return p
}

// cleanOptional is filepath.Clean that keeps an empty path empty.
func cleanOptional(p string) string {
	if p == "" {
		return ""
	}
	return filepath.Clean(p)
}

// apacheConfDir returns the first Apache config folder that exists on this host, or "".
func apacheConfDir() string {
	for _, d := range apacheConfDirs {
		if dirExists(d) {
			return d
		}
	}
	return ""
}

// apacheInfo reads the virtual hosts (-S) and modules (-M). Either may be "".
// Red Hat 9's apachectl refuses both options, so httpd itself is asked next.
func apacheInfo(ctx context.Context) (status, modules string) {
	for _, bin := range []string{"apachectl", "httpd"} {
		out, err := runFull(ctx, []string{bin, "-M"})
		if err != nil {
			continue
		}
		// -S exits non-zero on some setups yet still prints the list, so the output is kept either way.
		status, _ = runFull(ctx, []string{bin, "-S"})
		return status, out
	}
	return "", ""
}
