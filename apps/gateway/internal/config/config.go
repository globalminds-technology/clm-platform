// Package config holds the substation's local settings. Everything security
// relevant (allowed paths, reload commands) is local to the host: jobs cannot change it.
package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type Profile struct {
	Test   []string `json:"test,omitempty"`
	Reload []string `json:"reload,omitempty"`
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
	"/etc/postgresql", "/var/lib/postgresql", "/etc/mongod", "/var/www",
}

// Default reload/test commands per execution profile. Run without a shell.
var DefaultProfiles = map[string]Profile{
	"FILE":       {},
	"NGINX":      {Test: []string{"nginx", "-t"}, Reload: []string{"nginx", "-s", "reload"}},
	"APACHE":     {Test: []string{"apachectl", "configtest"}, Reload: []string{"apachectl", "graceful"}},
	"POSTGRESQL": {Reload: []string{"systemctl", "reload", "postgresql"}},
	"MONGODB":    {Reload: []string{"systemctl", "restart", "mongod"}},
}

// Load reads /etc/clm-substation/config.json (or CLM_CONFIG_FILE) if present, then
// applies environment overrides: CLM_HUB_URL, CLM_HUB_CA_FILE, CLM_STATE_DIR,
// CLM_ALLOWED_PATHS (comma separated), CLM_ENROLL_TOKEN.
func Load() (*Config, error) {
	c := &Config{StateDir: "/var/lib/clm-substation", AllowedPaths: DefaultAllowedPaths, Profiles: map[string]Profile{}}
	file := env("CLM_CONFIG_FILE", "/etc/clm-substation/config.json")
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
		if _, ok := c.Profiles[name]; !ok {
			c.Profiles[name] = p
		}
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
