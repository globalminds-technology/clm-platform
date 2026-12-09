package executor

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// checkPath allows only absolute paths inside the locally configured allow-list.
// Symlinks in existing parent directories are resolved first, so a link cannot be
// used to escape the allow-list.
func checkPath(allowed []string, p string) (string, error) {
	if p == "" || !filepath.IsAbs(p) {
		return "", fmt.Errorf("path %q must be absolute", p)
	}
	clean := filepath.Clean(p)
	resolved, err := resolveExisting(clean)
	if err != nil {
		return "", err
	}
	for _, a := range allowed {
		ra, err := resolveExisting(a)
		if err != nil {
			continue
		}
		if resolved == ra || strings.HasPrefix(resolved, ra+string(filepath.Separator)) {
			return clean, nil
		}
	}
	return "", fmt.Errorf("path %q is outside the allowed directories on this substation", p)
}

// resolveExisting resolves symlinks of the deepest existing ancestor and re-appends the rest.
func resolveExisting(p string) (string, error) {
	rest := ""
	cur := p
	for {
		if _, err := os.Lstat(cur); err == nil {
			r, err := filepath.EvalSymlinks(cur)
			if err != nil {
				return "", err
			}
			return filepath.Join(r, rest), nil
		} else if !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return p, nil
		}
		rest = filepath.Join(filepath.Base(cur), rest)
		cur = parent
	}
}
