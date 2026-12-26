//go:build !windows

package executor

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInstallTargetKeepsWhatTheAdminSet(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "new", "site.key")

	// New file: only services that run as their own user get the folder's owner.
	if o, mode := installAs("TOMCAT", file, 0o600, backup{}); o == nil || *o != *ownerOf(dir) || mode != 0o600 {
		t.Fatalf("new keystore: owner %v mode %o", o, mode)
	}
	if o, _ := installAs("NGINX", file, 0o600, backup{}); o != nil {
		t.Fatalf("new nginx file should stay with the substation's user, got %v", o)
	}
	// Existing file: same owner, group access kept, never open to everyone.
	owner := &fileOwner{uid: 1234, gid: 5678}
	o, mode := installAs("NGINX", file, 0o600, backup{existed: true, mode: 0o644, owner: owner})
	if o != owner || mode != 0o640 {
		t.Fatalf("existing file: owner %v mode %o", o, mode)
	}
	if os.Getuid() == 0 {
		f := filepath.Join(dir, "f")
		if err := os.WriteFile(f, nil, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := setOwner(f, owner); err != nil || *ownerOf(f) != *owner {
			t.Fatalf("setOwner: %v %v", err, ownerOf(f))
		}
	}
}
