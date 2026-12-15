//go:build !windows

package main

import (
	"context"
	"io"
	"os"
)

func runAsService(func(ctx context.Context) error) (bool, error) { return false, nil }
func serviceLog() io.Writer                                      { return os.Stdout }
func isService() bool                                            { return false }
