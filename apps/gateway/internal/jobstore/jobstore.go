// Package jobstore keeps verified jobs and undelivered results on local disk, so
// scheduled jobs run on time and results survive while the hub is unreachable.
package jobstore

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"sync"

	"github.com/clm-platform/gateway/internal/identity"
	"github.com/clm-platform/protocol"
)

var idRe = regexp.MustCompile(`^[0-9a-f-]{36}$`)

// Local job states.
const (
	StatePending = "PENDING" // waiting for notBefore
	StateRunning = "RUNNING" // started; if found at startup the run was interrupted
	StateDone    = "DONE"    // result is in the outbox (or delivered)
)

type Entry struct {
	Job   protocol.SignedJob `json:"job"`
	State string             `json:"state"`
}

// Outgoing is a result (with its progress events) waiting to be delivered.
type Outgoing struct {
	JobID   string              `json:"jobId"`
	Started bool                `json:"started"` // start was acknowledged by the hub
	Events  []protocol.JobEvent `json:"events"`
	Result  protocol.JobResult  `json:"result"`
}

type Store struct {
	mu        sync.Mutex
	jobsDir   string
	outboxDir string
}

func Open(stateDir string) (*Store, error) {
	s := &Store{jobsDir: filepath.Join(stateDir, "jobs"), outboxDir: filepath.Join(stateDir, "outbox")}
	for _, d := range []string{s.jobsDir, s.outboxDir} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			return nil, err
		}
	}
	return s, nil
}

func (s *Store) jobPath(id string) (string, error) {
	if !idRe.MatchString(id) {
		return "", errors.New("invalid job id")
	}
	return filepath.Join(s.jobsDir, id+".json"), nil
}

func (s *Store) Put(e Entry) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, err := s.jobPath(e.Job.ID)
	if err != nil {
		return err
	}
	b, _ := json.Marshal(e)
	return identity.WriteFileAtomic(p, b, 0o600)
}

func (s *Store) Has(id string) bool {
	p, err := s.jobPath(id)
	if err != nil {
		return false
	}
	_, err = os.Stat(p)
	return err == nil
}

func (s *Store) Delete(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, err := s.jobPath(id); err == nil {
		os.Remove(p)
	}
}

// List returns all held jobs ordered by notBefore.
func (s *Store) List() ([]Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	files, err := filepath.Glob(filepath.Join(s.jobsDir, "*.json"))
	if err != nil {
		return nil, err
	}
	out := make([]Entry, 0, len(files))
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			continue
		}
		var e Entry
		if json.Unmarshal(b, &e) == nil {
			out = append(out, e)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Job.NotBefore < out[j].Job.NotBefore })
	return out, nil
}

// IDs returns ids of jobs not yet finished (reported to the hub as cached).
func (s *Store) IDs() []string {
	entries, _ := s.List()
	ids := make([]string, 0, len(entries))
	for _, e := range entries {
		ids = append(ids, e.Job.ID)
	}
	return ids
}

func (s *Store) PutOutgoing(o Outgoing) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !idRe.MatchString(o.JobID) {
		return errors.New("invalid job id")
	}
	b, _ := json.Marshal(o)
	return identity.WriteFileAtomic(filepath.Join(s.outboxDir, o.JobID+".json"), b, 0o600)
}

func (s *Store) Outgoing() []Outgoing {
	s.mu.Lock()
	defer s.mu.Unlock()
	files, _ := filepath.Glob(filepath.Join(s.outboxDir, "*.json"))
	out := make([]Outgoing, 0, len(files))
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			continue
		}
		var o Outgoing
		if json.Unmarshal(b, &o) == nil {
			out = append(out, o)
		}
	}
	return out
}

func (s *Store) DeleteOutgoing(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if idRe.MatchString(id) {
		os.Remove(filepath.Join(s.outboxDir, id+".json"))
	}
}
