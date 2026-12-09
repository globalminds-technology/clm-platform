// Package hubclient makes the substation's outbound calls to the hub.
package hubclient

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/clm-platform/gateway/internal/identity"
	"github.com/clm-platform/protocol"
)

type Client struct {
	base string
	http *http.Client
}

// StatusError is a non-2xx answer from the hub.
type StatusError struct {
	Code int
	Body string
}

func (e *StatusError) Error() string { return fmt.Sprintf("hub returned %d: %s", e.Code, e.Body) }

func IsStatus(err error, code int) bool {
	var se *StatusError
	return errors.As(err, &se) && se.Code == code
}

func transport(cfg *tls.Config) *http.Client {
	cfg.MinVersion = tls.VersionTLS13
	return &http.Client{
		Timeout: 60 * time.Second,
		Transport: &http.Transport{
			TLSClientConfig:     cfg,
			Proxy:               http.ProxyFromEnvironment, // outbound corporate proxies
			TLSHandshakeTimeout: 15 * time.Second,
			IdleConnTimeout:     90 * time.Second,
		},
	}
}

// NewEnrollment returns a client without a client certificate, trusting caFile (if set)
// or the system roots.
func NewEnrollment(base, caFile string) (*Client, error) {
	cfg := &tls.Config{}
	if caFile != "" {
		pemData, err := os.ReadFile(caFile)
		if err != nil {
			return nil, err
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(pemData) {
			return nil, errors.New("hub CA file has no certificates")
		}
		cfg.RootCAs = pool
	}
	return &Client{base: base, http: transport(cfg)}, nil
}

// New returns an mTLS client. The hub is trusted only via the CA received at enrollment.
func New(base string, id *identity.Identity) *Client {
	return &Client{base: base, http: transport(&tls.Config{Certificates: []tls.Certificate{id.Cert}, RootCAs: id.CA})}
}

func (c *Client) post(ctx context.Context, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return &StatusError{Code: resp.StatusCode, Body: string(bytes.TrimSpace(data))}
	}
	if out != nil {
		return json.Unmarshal(data, out)
	}
	return nil
}

func (c *Client) Enroll(ctx context.Context, r protocol.EnrollRequest) (*protocol.EnrollResponse, error) {
	var out protocol.EnrollResponse
	return &out, c.post(ctx, protocol.PathEnroll, r, &out)
}

func (c *Client) Rotate(ctx context.Context, csr string) (*protocol.RotateResponse, error) {
	var out protocol.RotateResponse
	return &out, c.post(ctx, protocol.PathRotate, protocol.RotateRequest{CSRPem: csr}, &out)
}

func (c *Client) Poll(ctx context.Context, r protocol.PollRequest) (*protocol.PollResponse, error) {
	var out protocol.PollResponse
	return &out, c.post(ctx, protocol.PathPoll, r, &out)
}

func (c *Client) Start(ctx context.Context, jobID string) error {
	return c.post(ctx, protocol.PathJobPrefix+jobID+"/start", struct{}{}, nil)
}

func (c *Client) Event(ctx context.Context, jobID string, ev protocol.JobEvent) error {
	return c.post(ctx, protocol.PathJobPrefix+jobID+"/events", ev, nil)
}

func (c *Client) Result(ctx context.Context, jobID string, r protocol.JobResult) error {
	return c.post(ctx, protocol.PathJobPrefix+jobID+"/result", r, nil)
}
