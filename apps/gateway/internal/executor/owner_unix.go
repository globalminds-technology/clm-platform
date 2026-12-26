//go:build !windows

package executor

import (
	"os"
	"path/filepath"
	"syscall"
)

// fileOwner is a file's user and group; nil when unknown.
type fileOwner struct{ uid, gid int }

func ownerOf(path string) *fileOwner {
	st, err := os.Stat(path)
	if err != nil {
		return nil
	}
	s, ok := st.Sys().(*syscall.Stat_t)
	if !ok {
		return nil
	}
	return &fileOwner{int(s.Uid), int(s.Gid)}
}

// folderOwner is the owner of the closest folder above path that already exists.
func folderOwner(path string) *fileOwner {
	for d := filepath.Dir(path); ; d = filepath.Dir(d) {
		if o := ownerOf(d); o != nil || d == filepath.Dir(d) {
			return o
		}
	}
}

func setOwner(path string, o *fileOwner) error {
	if cur := ownerOf(path); o == nil || cur != nil && *cur == *o {
		return nil
	}
	return os.Chown(path, o.uid, o.gid)
}
