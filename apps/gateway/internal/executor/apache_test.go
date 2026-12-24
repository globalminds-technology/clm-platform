package executor

import (
	"strings"
	"testing"
)

const apacheMods = " core_module (static)\n ssl_module (shared)\n"

func TestPlanApacheNewName(t *testing.T) {
	path, conf, skip := planApacheConfig([]string{"shop.example.com", "www.example.com"},
		"/etc/apache2/ssl/shop.crt", "/etc/apache2/ssl/shop.key", "/etc/apache2/ssl/shop.chain.crt",
		"", apacheMods, "/etc/apache2/conf-enabled")
	if skip != "" {
		t.Fatalf("unexpected skip: %s", skip)
	}
	if path != "/etc/apache2/conf-enabled/clm-shop-example-com.conf" {
		t.Fatalf("path = %s", path)
	}
	for _, want := range []string{"ServerName shop.example.com", "ServerAlias www.example.com", "SSLEngine on",
		"SSLCertificateFile /etc/apache2/ssl/shop.crt", "SSLCertificateChainFile /etc/apache2/ssl/shop.chain.crt",
		"Redirect permanent / https://shop.example.com/"} {
		if !strings.Contains(conf, want) {
			t.Errorf("config missing %q:\n%s", want, conf)
		}
	}
}

func TestPlanApacheSkips(t *testing.T) {
	names := []string{"shop.example.com"}
	cases := map[string]struct{ status, mods, dir, name string }{
		"existing vhost": {"port 443 namevhost shop.example.com (/etc/httpd/conf.d/shop.conf:1)\n", apacheMods, "/etc/httpd/conf.d", "already serves"},
		"alias":          {"port 80 namevhost other.com (/x.conf:1)\n   alias shop.example.com\n", apacheMods, "/etc/httpd/conf.d", "already serves"},
		"no ssl module":  {"", " core_module (static)\n", "/etc/httpd/conf.d", "SSL module"},
		"no modules":     {"", "", "/etc/httpd/conf.d", "module list"},
		"no folder":      {"", apacheMods, "", "no Apache config folder"},
	}
	for name, c := range cases {
		_, _, skip := planApacheConfig(names, "/etc/httpd/ssl/a.crt", "/etc/httpd/ssl/a.key", "", c.status, c.mods, c.dir)
		if !strings.Contains(skip, c.name) {
			t.Errorf("%s: skip = %q, want it to contain %q", name, skip, c.name)
		}
	}
}

func TestPlanApacheOwnFileOnRenewal(t *testing.T) {
	own := "/etc/httpd/conf.d/clm-shop-example-com.conf"
	status := "port 443 namevhost shop.example.com (" + own + ":8)\n   alias www.example.com\n"
	_, _, skip := planApacheConfig([]string{"shop.example.com", "www.example.com"},
		"/etc/httpd/ssl/a.crt", "/etc/httpd/ssl/a.key", "", status, apacheMods, "/etc/httpd/conf.d")
	if skip != "" {
		t.Fatalf("own file should be rewritten on renewal, got skip %q", skip)
	}
}

func TestPlanApacheUnsafeAndWildcard(t *testing.T) {
	if _, _, skip := planApacheConfig([]string{"bad name;"}, "/a/b.crt", "/a/b.key", "", "", apacheMods, "/etc/httpd/conf.d"); skip == "" {
		t.Error("unsafe name must be skipped")
	}
	if _, _, skip := planApacheConfig([]string{"a.com"}, "/a/b c.crt", "/a/b.key", "", "", apacheMods, "/etc/httpd/conf.d"); skip == "" {
		t.Error("unsafe path must be skipped")
	}
	if _, _, skip := planApacheConfig([]string{"*.example.com"}, "/a/b.crt", "/a/b.key", "", "", apacheMods, "/etc/httpd/conf.d"); skip == "" {
		t.Error("wildcard-only certificate must be skipped")
	}
	_, conf, skip := planApacheConfig([]string{"*.example.com", "example.com"}, "/a/b.crt", "/a/b.key", "", "", apacheMods, "/etc/httpd/conf.d")
	if skip != "" || !strings.Contains(conf, "ServerName example.com") || !strings.Contains(conf, "ServerAlias *.example.com") {
		t.Errorf("wildcard + apex should use apex as ServerName: skip=%q\n%s", skip, conf)
	}
}

func TestRemapApachePath(t *testing.T) {
	if got := remapApachePath("/etc/apache2/ssl/a.crt", false, true); got != "/etc/httpd/ssl/a.crt" {
		t.Errorf("red hat remap = %s", got)
	}
	if got := remapApachePath("/etc/apache2/ssl/a.crt", true, false); got != "/etc/apache2/ssl/a.crt" {
		t.Errorf("debian must not change: %s", got)
	}
	if got := remapApachePath("/custom/a.crt", false, true); got != "/custom/a.crt" {
		t.Errorf("custom path must not change: %s", got)
	}
}
