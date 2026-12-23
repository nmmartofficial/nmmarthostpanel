//go:build !windows

package main

import "errors"

func spoolToWindows(string, []byte) (uint32, error) {
	return 0, errors.New("Windows print spooler is only available on the counter PC")
}
