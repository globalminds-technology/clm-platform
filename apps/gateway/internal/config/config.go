package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"time"
)

type Config struct {
	ControlPlaneURL   string
	EnrollmentToken   string
	GatewayID         string
	GatewaySecret     string
	HeartbeatInterval time.Duration
	Version           string
	Hostname          string
	StateFile         string
}

// persistedState is the gateway identity saved after enrollment.
type persistedState struct {
	GatewayID     string `json:"gatewayId"`
	GatewaySecret string `json:"gatewaySecret"`
}

func LoadConfig() *Config {
	controlPlane := os.Getenv("CLM_CONTROL_PLANE_URL")
	if controlPlane == "" {
		controlPlane = "http://localhost:4000/api/v1"
	}

	token := os.Getenv("CLM_ENROLLMENT_TOKEN")
	gatewayID := os.Getenv("CLM_GATEWAY_ID")
	gatewaySecret := os.Getenv("CLM_GATEWAY_SECRET")

	hostname, err := os.Hostname()
	if err != nil {
		hostname = "gateway-host-local"
	}

	stateFile := os.Getenv("CLM_STATE_FILE")
	if stateFile == "" {
		stateFile = "/etc/clm/gateway-state.json"
	}

	// Env vars win; otherwise fall back to the state saved at enrollment.
	if gatewayID == "" || gatewaySecret == "" {
		if data, err := os.ReadFile(stateFile); err == nil {
			var st persistedState
			if json.Unmarshal(data, &st) == nil && st.GatewayID != "" && st.GatewaySecret != "" {
				gatewayID, gatewaySecret = st.GatewayID, st.GatewaySecret
			}
		}
	}

	return &Config{
		StateFile:         stateFile,
		ControlPlaneURL:   controlPlane,
		EnrollmentToken:   token,
		GatewayID:         gatewayID,
		GatewaySecret:     gatewaySecret,
		HeartbeatInterval: 30 * time.Second,
		Version:           "1.0.0",
		Hostname:          hostname,
	}
}


// SaveCredentials writes the gateway identity to the state file (mode 0600).
func (c *Config) SaveCredentials() error {
	if err := os.MkdirAll(filepath.Dir(c.StateFile), 0o700); err != nil {
		return err
	}
	data, err := json.Marshal(persistedState{GatewayID: c.GatewayID, GatewaySecret: c.GatewaySecret})
	if err != nil {
		return err
	}
	return os.WriteFile(c.StateFile, data, 0o600)
}
