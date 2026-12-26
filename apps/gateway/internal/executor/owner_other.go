//go:build windows

package executor

// Windows targets use the certificate store; files keep the rights of their folder.
type fileOwner struct{}

func ownerOf(string) *fileOwner         { return nil }
func folderOwner(string) *fileOwner     { return nil }
func setOwner(string, *fileOwner) error { return nil }
