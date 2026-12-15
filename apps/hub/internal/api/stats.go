package api

import "sync/atomic"

// Stats are process-lifetime counters, published in the hub heartbeat.
type Stats struct {
	Polls, Enrollments, JobsDelivered, Results, Errors atomic.Int64
}

func (s *Stats) Snapshot() map[string]int64 {
	return map[string]int64{
		"polls": s.Polls.Load(), "enrollments": s.Enrollments.Load(), "jobsDelivered": s.JobsDelivered.Load(),
		"results": s.Results.Load(), "errors": s.Errors.Load(),
	}
}
