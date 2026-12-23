package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

var id = "550e8400-e29b-41d4-a716-446655440000"

func sample(h int) receiptJob {
	j := receiptJob{ID: id, Width: widthDots, Height: h, Raster: make([]byte, widthDots/8*h)}
	j.Raster[3*(widthDots/8)+10] = 0xff
	j.Raster[(h-5)*(widthDots/8)+10] = 0xff
	return j
}
func TestVariableLengthAndCut(t *testing.T) {
	short, err := receiptBytes(sample(240), true)
	if err != nil {
		t.Fatal(err)
	}
	long, err := receiptBytes(sample(880), true)
	if err != nil {
		t.Fatal(err)
	}
	var rows int
	for i := 5; i < len(long)-4; {
		if !bytes.Equal(long[i:i+4], []byte{0x1d, 'v', '0', 0}) {
			t.Fatal("malformed band")
		}
		cols := int(long[i+4]) + int(long[i+5])*256
		h := int(long[i+6]) + int(long[i+7])*256
		if cols != 72 || h > 192 || h < 1 {
			t.Fatal("unsupported raster dimensions")
		}
		rows += h
		i += 8 + cols*h
	}
	if rows != 880 || len(long) <= len(short) || !bytes.HasSuffix(long, []byte{0x1d, 'V', 66, 32}) {
		t.Fatal("fixed/cut error")
	}
	blank := sample(240)
	clear(blank.Raster)
	if _, err := receiptBytes(blank, true); err == nil {
		t.Fatal("blank accepted")
	}
	bare, err := receiptBytes(sample(240), false)
	if err != nil || !bytes.HasSuffix(bare, []byte{0x1b, 'd', 3}) {
		t.Fatal("no-cut fallback")
	}
}
func TestBridge(t *testing.T) {
	sent := 0
	b := &bridge{token: "code", cut: true, spool: func([]byte) (uint32, error) { sent++; return 42, nil }, results: map[string]reply{}}
	send := func(origin, host, token, method string) *httptest.ResponseRecorder {
		j, _ := json.Marshal(sample(240))
		r := httptest.NewRequest(method, "/v1/receipt", bytes.NewReader(j))
		r.Host = host
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-NM-Print-Code", token)
		r.Header.Set("Access-Control-Request-Method", "POST")
		w := httptest.NewRecorder()
		b.ServeHTTP(w, r)
		return w
	}
	if send("https://untrusted.invalid", address, "code", "POST").Code != 403 ||
		send(liveOrigin, "wrong", "code", "POST").Code != 403 ||
		send(liveOrigin, address, "wrong", "POST").Code != 403 ||
		send(liveOrigin, address, "code", "GET").Code != 403 ||
		send(liveOrigin, address, "", "OPTIONS").Code != 204 || sent != 0 {
		t.Fatal("unexpected spool access")
	}
	for range []int{1, 2} {
		r := send(liveOrigin, address, "code", "POST")
		if r.Code != http.StatusOK || !bytes.Contains(r.Body.Bytes(), []byte(`"jobId":42`)) {
			t.Fatal(r.Body.String())
		}
	}
	if sent != 1 {
		t.Fatal("duplicate print")
	}
}
