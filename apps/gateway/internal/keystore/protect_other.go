//go:build !windows

package keystore

import "os"

const masterFileProtection = "file (0600)"

func protectMaster(b []byte) ([]byte, error)   { return b, nil }
func unprotectMaster(b []byte) ([]byte, error) { return b, nil }

// HardenStateDir makes the state directory owner-only.
func HardenStateDir(dir string) error { return os.Chmod(dir, 0o700) }
