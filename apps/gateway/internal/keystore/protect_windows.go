//go:build windows

package keystore

import (
	"os/exec"
	"unsafe"

	"golang.org/x/sys/windows"
)

const masterFileProtection = "DPAPI (machine)"

// DPAPI, machine scope: the master key file is useless when copied to another host.
func protectMaster(b []byte) ([]byte, error) {
	in := windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}
	var out windows.DataBlob
	if err := windows.CryptProtectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN|windows.CRYPTPROTECT_LOCAL_MACHINE, &out); err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return append([]byte{}, unsafe.Slice(out.Data, out.Size)...), nil
}

func unprotectMaster(b []byte) ([]byte, error) {
	in := windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}
	var out windows.DataBlob
	if err := windows.CryptUnprotectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return append([]byte{}, unsafe.Slice(out.Data, out.Size)...), nil
}

// HardenStateDir limits the state directory to SYSTEM and Administrators (by SID,
// so it works on any Windows language), with inheritance from the parent removed.
// When the substation runs as another account (a console run by a non-elevated
// user), that account keeps access too; otherwise it would lock itself out.
func HardenStateDir(dir string) error {
	args := []string{dir, "/inheritance:r", "/grant:r", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"}
	if sid := currentUserSID(); sid != "" && sid != "S-1-5-18" {
		args = append(args, "*"+sid+":(OI)(CI)F")
	}
	return exec.Command("icacls.exe", args...).Run()
}

func currentUserSID() string {
	u, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return ""
	}
	return u.User.Sid.String()
}
