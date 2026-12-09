package deployer

import (
	"fmt"
	"time"
)

type DeploymentResult struct {
	DeployTargetType string    `json:"deployTargetType"`
	Status           string    `json:"status"`
	ResourceARN      string    `json:"resourceArn,omitempty"`
	DeployedAt       time.Time `json:"deployedAt"`
	Message          string    `json:"message"`
}

type ACMDeployer struct{}

func NewACMDeployer() *ACMDeployer {
	return &ACMDeployer{}
}

// DeployCertificate is not implemented in this agent yet. It fails explicitly
// instead of reporting a deployment that did not happen. The real ACM
// ImportCertificate path is part of the Go hub/substation rewrite (Phase 2).
func (d *ACMDeployer) DeployCertificate(domain string, targetType string, certPEM string, keyPEM string) (*DeploymentResult, error) {
	if domain == "" {
		return nil, fmt.Errorf("domain is required for deployment")
	}
	return nil, fmt.Errorf("deploy target %q is not supported by this gateway build", targetType)
}
