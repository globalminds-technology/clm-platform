package executor

import (
	"strings"
	"testing"
)

func yes(string) bool { return true }

func TestPlanWritesBlockForNewName(t *testing.T) {
	dump := "# configuration file /etc/nginx/nginx.conf:\nserver { listen 80 default_server; server_name _; }\n"
	path, conf, skip := planNginxConfig([]string{"test.example.space"}, "/etc/nginx/ssl/test.example.space.crt", "/etc/nginx/ssl/test.example.space.key", "", dump, yes, true)
	if skip != "" {
		t.Fatalf("unexpected skip: %s", skip)
	}
	if path != "/etc/nginx/conf.d/clm-test-example-space.conf" {
		t.Fatalf("path = %s", path)
	}
	for _, want := range []string{
		"listen 443 ssl;", "server_name test.example.space;", "return 301 https://$host$request_uri;",
		"ssl_certificate /etc/nginx/ssl/test.example.space.crt;", "ssl_certificate_key /etc/nginx/ssl/test.example.space.key;",
	} {
		if !strings.Contains(conf, want) {
			t.Errorf("config is missing %q:\n%s", want, conf)
		}
	}
}

func TestPlanLeavesExistingConfigAlone(t *testing.T) {
	dump := "# configuration file /etc/nginx/conf.d/mysite.conf:\nserver {\n  server_name test.example.space www.example.space;\n}\n"
	_, _, skip := planNginxConfig([]string{"test.example.space"}, "/etc/nginx/ssl/a.crt", "/etc/nginx/ssl/a.key", "", dump, yes, true)
	if !strings.Contains(skip, "already serves") {
		t.Fatalf("expected a skip, got %q", skip)
	}
}

func TestPlanIgnoresItsOwnFileOnRenewal(t *testing.T) {
	own := "/etc/nginx/conf.d/clm-test-example-space.conf"
	dump := "# configuration file " + own + ":\nserver {\n  server_name test.example.space;\n}\n"
	path, _, skip := planNginxConfig([]string{"test.example.space"}, "/etc/nginx/ssl/a.crt", "/etc/nginx/ssl/a.key", "", dump, yes, true)
	if skip != "" || path != own {
		t.Fatalf("renewal must rewrite its own file; path=%s skip=%q", path, skip)
	}
}

func TestPlanRefusesUnsafeInput(t *testing.T) {
	cases := []struct {
		name  string
		names []string
		cert  string
		chain string
		dir   bool
	}{
		{"semicolon in name", []string{"a.com; evil"}, "/etc/nginx/ssl/a.crt", "", true},
		{"newline in name", []string{"a.com\nlisten 1"}, "/etc/nginx/ssl/a.crt", "", true},
		{"brace in path", []string{"a.com"}, "/etc/nginx/ssl/a{.crt", "", true},
		{"space in path", []string{"a.com"}, "/etc/nginx/ssl/a b.crt", "", true},
		{"separate chain", []string{"a.com"}, "/etc/nginx/ssl/a.crt", "/etc/nginx/ssl/chain.crt", true},
		{"no conf dir", []string{"a.com"}, "/etc/nginx/ssl/a.crt", "", false},
		{"no names", nil, "/etc/nginx/ssl/a.crt", "", true},
	}
	for _, c := range cases {
		if _, conf, skip := planNginxConfig(c.names, c.cert, "/etc/nginx/ssl/a.key", c.chain, "", yes, c.dir); skip == "" || conf != "" {
			t.Errorf("%s: should be refused (skip=%q)", c.name, skip)
		}
	}
}

func TestWildcardFileName(t *testing.T) {
	if got := nginxConfName("*.Example.com"); got != "clm-wildcard-example-com.conf" {
		t.Fatalf("got %s", got)
	}
}

func TestWebNamesDedupes(t *testing.T) {
	got := webNames([]string{"A.com", "b.com"}, "a.com")
	if len(got) != 2 || got[0] != "a.com" || got[1] != "b.com" {
		t.Fatalf("got %v", got)
	}
}
