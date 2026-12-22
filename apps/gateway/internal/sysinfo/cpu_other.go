//go:build !unix

package sysinfo

import "time"

// CPU sampling on Windows is added with the Windows build (Phase 7).
func processCPUTime() time.Duration { return 0 }
