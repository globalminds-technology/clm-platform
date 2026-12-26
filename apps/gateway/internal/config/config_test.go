package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPartialProfileKeepsDefaults(t *testing.T) {
	file := filepath.Join(t.TempDir(), "config.json")
	data := `{"hubUrl":"https://hub:8443","profiles":{"TOMCAT":{"keystorePassword":"x"},"NGINX":{"reload":[]},"HAPROXY":{"reload":["true"]}}}`
	if err := os.WriteFile(file, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CLM_CONFIG_FILE", file)
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if p := c.Profiles["TOMCAT"]; p.KeystorePassword != "x" || len(p.Reload) == 0 {
		t.Errorf("setting only the password must keep the restart command: %+v", p)
	}
	if p := c.Profiles["NGINX"]; len(p.Reload) != 0 || len(p.Test) == 0 {
		t.Errorf("an empty list switches one command off: %+v", p)
	}
	if p := c.Profiles["HAPROXY"]; p.Reload[0] != "true" || len(p.Test) == 0 {
		t.Errorf("own command wins, the rest stays default: %+v", p)
	}
	if len(c.Profiles["APACHE"].Reload) == 0 {
		t.Error("profiles not in the file use the defaults")
	}
}
