package main

import (
	"fmt"
	"runtime"
	"syscall"
	"unsafe"
)

var winspool = syscall.NewLazyDLL("winspool.drv")
var openPrinter = winspool.NewProc("OpenPrinterW")
var closePrinter = winspool.NewProc("ClosePrinter")
var startDoc = winspool.NewProc("StartDocPrinterW")
var endDoc = winspool.NewProc("EndDocPrinter")
var startPage = winspool.NewProc("StartPagePrinter")
var endPage = winspool.NewProc("EndPagePrinter")
var writePrinter = winspool.NewProc("WritePrinter")
var abortPrinter = winspool.NewProc("AbortPrinter")

type docInfo struct{ Name, Output, DataType *uint16 }

func spoolToWindows(printer string, p []byte) (uint32, error) {
	name, err := syscall.UTF16PtrFromString(printer)
	if err != nil {
		return 0, err
	}
	title, _ := syscall.UTF16PtrFromString("NM Mart thermal receipt")
	raw, _ := syscall.UTF16PtrFromString("RAW")
	var h syscall.Handle
	if ok, _, e := openPrinter.Call(uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&h)), 0); ok == 0 {
		return 0, fmt.Errorf("open queue: %w", e)
	}
	defer closePrinter.Call(uintptr(h))
	doc := docInfo{Name: title, DataType: raw}
	id, _, e := startDoc.Call(uintptr(h), 1, uintptr(unsafe.Pointer(&doc)))
	runtime.KeepAlive(doc)
	if id == 0 {
		return 0, fmt.Errorf("start job: %w", e)
	}
	done := false
	defer func() {
		if !done {
			abortPrinter.Call(uintptr(h))
		}
	}()
	if ok, _, e := startPage.Call(uintptr(h)); ok == 0 {
		return uint32(id), fmt.Errorf("start page: %w", e)
	}
	var n uint32
	ok, _, e := writePrinter.Call(uintptr(h), uintptr(unsafe.Pointer(&p[0])), uintptr(len(p)), uintptr(unsafe.Pointer(&n)))
	runtime.KeepAlive(p)
	if ok == 0 || int(n) != len(p) {
		return uint32(id), fmt.Errorf("write job (%d/%d): %w", n, len(p), e)
	}
	if ok, _, e := endPage.Call(uintptr(h)); ok == 0 {
		return uint32(id), fmt.Errorf("end page: %w", e)
	}
	if ok, _, e := endDoc.Call(uintptr(h)); ok == 0 {
		return uint32(id), fmt.Errorf("end job: %w", e)
	}
	done = true
	return uint32(id), nil
}
