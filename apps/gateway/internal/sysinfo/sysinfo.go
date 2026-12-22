// Package sysinfo reports real host and process metrics.
package sysinfo

import (
	"net"
	"os"
	"runtime"
	"time"
)

var started = time.Now()

func Hostname() string {
	h, _ := os.Hostname()
	return h
}

// OutboundIP is the local address used for outbound traffic (no packets are sent).
func OutboundIP() string {
	conn, err := net.Dial("udp", "192.0.2.1:9")
	if err != nil {
		return ""
	}
	defer conn.Close()
	return conn.LocalAddr().(*net.UDPAddr).IP.String()
}

func OS() string { return runtime.GOOS + "/" + runtime.GOARCH }

func MemoryMB() float64 {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	return float64(ms.Sys) / 1048576.0
}

func UptimeSec() int64 { return int64(time.Since(started).Seconds()) }

// CPUSampler returns process CPU % since the previous call.
type CPUSampler struct {
	lastCPU  time.Duration
	lastWall time.Time
}

func (s *CPUSampler) Percent() float64 {
	cpu := processCPUTime()
	now := time.Now()
	defer func() { s.lastCPU, s.lastWall = cpu, now }()
	if s.lastWall.IsZero() || cpu == 0 {
		return 0
	}
	wall := now.Sub(s.lastWall)
	if wall <= 0 {
		return 0
	}
	return float64(cpu-s.lastCPU) / float64(wall) * 100
}
