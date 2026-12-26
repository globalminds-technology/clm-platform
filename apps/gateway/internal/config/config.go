// Package config holds the substation's local settings. Everything security
// relevant (allowed paths, reload commands) is local to the host: jobs cannot change it.
package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type Profile struct {
	Test   []string `json:"test,omitempty"`
	Reload []string `json:"reload,omitempty"`
	// TOMCAT: password of the PKCS#12 keystores this substation writes (must match
	// server.xml). Local only; jobs never carry it. CLM_KEYSTORE_PASSWORD overrides.
	KeystorePassword string `json:"keystorePassword,omitempty"`
	// KUBERNETES: kubectl binary and optional kubeconfig used for secrets.
	Kubectl    string `json:"kubectl,omitempty"`
	Kubeconfig string `json:"kubeconfig,omitempty"`
}

type Config struct {
	HubURL       string             `json:"hubUrl"`
	HubCAFile    string             `json:"hubCaFile,omitempty"` // trust anchor for enrollment (dev / private CA)
	StateDir     string             `json:"stateDir"`
	AllowedPaths []string           `json:"allowedPaths"`
	Profiles     map[string]Profile `json:"profiles"`
	TickInterval time.Duration      `json:"-"`
	EnrollToken  string             `json:"-"`
}

var DefaultAllowedPaths = []string{
	"/etc/ssl/clm", "/etc/pki/clm", "/etc/nginx/ssl", "/etc/apache2/ssl", "/etc/httpd/ssl",
	"/etc/postgresql", "/var/lib/postgresql", "/etc/mongod", "/var/www", "/etc/haproxy/certs", "/opt/tomcat/conf",
}

// Default reload/test commands per execution profile. Run without a shell.
var DefaultProfiles = map[string]Profile{
	"FILE":       {},
	"NGINX":      {Test: []string{"nginx", "-t"}, Reload: []string{"nginx", "-s", "reload"}},
	"APACHE":     {Test: []string{"apachectl", "configtest"}, Reload: []string{"apachectl", "graceful"}},
	"POSTGRESQL": {Reload: []string{"systemctl", "reload", "postgresql"}},
	"MONGODB":    {Reload: []string{"systemctl", "restart", "mongod"}},
	"HAPROXY":    {Test: []string{"haproxy", "-c", "-f", "/etc/haproxy/haproxy.cfg"}, Reload: []string{"systemctl", "reload", "haproxy"}},
	"TOMCAT":     {Reload: []string{"systemctl", "restart", "tomcat"}},
	"KUBERNETES": {Kubectl: "kubectl"},
	// Windows targets are handled natively (certificate store, IIS bindings, SQL Server
	// registry and service); no reload command is needed.
	"IIS":           {},
	"WINDOWS_STORE": {},
	"MSSQL":         {},
}

// Windows defaults.
var windowsAllowedPaths = []string{`C:\ProgramData\CertFlow\certs`, `C:\inetpub`, `C:\Program Files\Apache Software Foundation`}

// Load reads /etc/clm-substation/config.json (or CLM_CONFIG_FILE) if present, then
// applies environment overrides: CLM_HUB_URL, CLM_HUB_CA_FILE, CLM_STATE_DIR,
// CLM_ALLOWED_PATHS (comma separated), CLM_ENROLL_TOKEN.
func Load() (*Config, error) {
	c := &Config{StateDir: "/var/lib/clm-substation", AllowedPaths: DefaultAllowedPaths, Profiles: map[string]Profile{}}
	file := env("CLM_CONFIG_FILE", "/etc/clm-substation/config.json")
	if runtime.GOOS == "windows" {
		base := filepath.Join(env("ProgramData", `C:\ProgramData`), "CertFlow", "Substation")
		c.StateDir, c.AllowedPaths = filepath.Join(base, "state"), append([]string{}, windowsAllowedPaths...)
		file = env("CLM_CONFIG_FILE", filepath.Join(base, "config.json"))
	} else {
		c.AllowedPaths = append([]string{}, DefaultAllowedPaths...)
	}
	if data, err := os.ReadFile(file); err == nil {
		if err := json.Unmarshal(data, c); err != nil {
			return nil, errors.New("config file " + file + ": " + err.Error())
		}
	}
	c.HubURL = env("CLM_HUB_URL", c.HubURL)
	c.HubCAFile = env("CLM_HUB_CA_FILE", c.HubCAFile)
	c.StateDir = env("CLM_STATE_DIR", c.StateDir)
	if v := os.Getenv("CLM_ALLOWED_PATHS"); v != "" {
		c.AllowedPaths = splitList(v)
	}
	c.EnrollToken = os.Getenv("CLM_ENROLL_TOKEN")
	c.TickInterval = 15 * time.Second
	if d, err := time.ParseDuration(os.Getenv("CLM_TICK_INTERVAL")); err == nil && d > 0 {
		c.TickInterval = d
	}
	for name, p := range DefaultProfiles {
		// Fill in only what the config file leaves out, so setting one field (for example
		// the Tomcat password) does not switch off the rest. An empty list turns a command off.
		own := c.Profiles[name]
		if own.Test == nil {
			own.Test = p.Test
		}
		if own.Reload == nil {
			own.Reload = p.Reload
		}
		if own.Kubectl == "" {
			own.Kubectl = p.Kubectl
		}
		c.Profiles[name] = own
	}
	if v := os.Getenv("CLM_KEYSTORE_PASSWORD"); v != "" {
		t := c.Profiles["TOMCAT"]
		t.KeystorePassword = v
		c.Profiles["TOMCAT"] = t
	}
	for i, p := range c.AllowedPaths {
		c.AllowedPaths[i] = filepath.Clean(p)
	}
	if c.HubURL == "" {
		return nil, errors.New("hub URL is required (CLM_HUB_URL)")
	}
	c.HubURL = strings.TrimRight(c.HubURL, "/")
	if !strings.HasPrefix(c.HubURL, "https://") {
		return nil, errors.New("hub URL must use https://")
	}
	return c, nil
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func splitList(v string) []string {
	var out []string
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
