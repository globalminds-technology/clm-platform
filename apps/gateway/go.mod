module github.com/clm-platform/gateway

go 1.22

require (
	github.com/clm-platform/protocol v0.0.0
	golang.org/x/sys v0.28.0
	software.sslmate.com/src/go-pkcs12 v0.5.0
)

require golang.org/x/crypto v0.31.0 // indirect

replace github.com/clm-platform/protocol => ../../packages/gateway-protocol
