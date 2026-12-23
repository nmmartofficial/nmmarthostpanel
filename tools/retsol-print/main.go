package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	address    = "127.0.0.1:17882"
	liveOrigin = "https://admin.nmmart.in"
	widthDots  = 576 // screenshot confirms 72.1 mm printable profile, 203 dpi
	dotsPerMM  = 8
	maxRows    = 9600
)

type receiptJob struct {
	ID     string `json:"id"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Raster []byte `json:"raster"`
}
type reply struct {
	Status   string  `json:"status"`
	Message  string  `json:"message,omitempty"`
	JobID    uint32  `json:"jobId,omitempty"`
	LengthMM float64 `json:"lengthMm,omitempty"`
	Cut      bool    `json:"cut,omitempty"`
}
type spoolFunc func([]byte) (uint32, error)
type bridge struct {
	token      string
	testOrigin string
	cut        bool
	preview    bool
	spool      spoolFunc
	mu         sync.Mutex
	results    map[string]reply
}

var validID = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

func receiptBytes(job receiptJob, cut bool) ([]byte, error) {
	if job.Width != widthDots || job.Height < 1 || job.Height > maxRows || len(job.Raster) != widthDots/8*job.Height {
		return nil, errors.New("unsupported receipt size")
	}
	cols := widthDots / 8
	last := 0
	first := job.Height
	for y := 0; y < job.Height; y++ {
		for _, b := range job.Raster[y*cols : (y+1)*cols] {
			if b != 0 {
				if y < first {
					first = y
				}
				last = y + 1
				break
			}
		}
	}
	if last == 0 {
		return nil, errors.New("blank receipt")
	}
	if first > 8 {
		first -= 8
	} else {
		first = 0
	}
	if last+8 <= job.Height {
		last += 8
	} else {
		last = job.Height
	}
	var out bytes.Buffer
	out.Write([]byte{0x1b, '@', 0x1b, 'a', 0})
	// Small raster bands. The height is the actual receipt, never a fixed page.
	for top := first; top < last; top += 192 {
		end := top + 192
		if end > last {
			end = last
		}
		lines := end - top
		out.Write([]byte{0x1d, 'v', '0', 0, byte(cols), 0, byte(lines), byte(lines >> 8)})
		out.Write(job.Raster[top*cols : end*cols])
	}
	// The cut command advances to the cutter plus 4 mm. Without cut leave
	// a small manual tear allowance; no fixed-height paper feed is requested.
	if cut {
		out.Write([]byte{0x1d, 'V', 66, 32})
	} else {
		out.Write([]byte{0x1b, 'd', 3})
	}
	return out.Bytes(), nil
}
func respond(w http.ResponseWriter, status int, v reply) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func (b *bridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Vary", "Origin")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	origin := r.Header.Get("Origin")
	if r.Host != address || (origin != liveOrigin && (b.testOrigin == "" || origin != b.testOrigin)) || r.URL.RawQuery != "" || r.URL.Path != "/v1/receipt" {
		respond(w, 403, reply{Status: "rejected"})
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", origin)
	if r.Method == "OPTIONS" && r.Header.Get("Access-Control-Request-Method") == "POST" {
		w.Header().Set("Access-Control-Allow-Methods", "POST")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-NM-Print-Code")
		if r.Header.Get("Access-Control-Request-Private-Network") == "true" {
			w.Header().Set("Access-Control-Allow-Private-Network", "true")
		}
		w.WriteHeader(204)
		return
	}
	if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" || subtle.ConstantTimeCompare([]byte(b.token), []byte(r.Header.Get("X-NM-Print-Code"))) != 1 {
		respond(w, 403, reply{Status: "rejected", Message: "Check the print pairing code and origin."})
		return
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1_000_000))
	dec.DisallowUnknownFields()
	var job receiptJob
	if err := dec.Decode(&job); err != nil || !validID.MatchString(job.ID) || dec.Decode(&struct{}{}) != io.EOF {
		respond(w, 400, reply{Status: "rejected", Message: "Invalid receipt."})
		return
	}
	raw, err := receiptBytes(job, b.cut)
	if err != nil {
		respond(w, 400, reply{Status: "rejected", Message: err.Error()})
		return
	}

	b.mu.Lock()
	if prior, ok := b.results[job.ID]; ok {
		b.mu.Unlock()
		respond(w, 200, prior)
		return
	}
	if len(b.results) >= 4000 {
		b.mu.Unlock()
		respond(w, 503, reply{Status: "rejected", Message: "Restart the print helper before sending another receipt."})
		return
	}
	if !b.muPrintAvailable() {
		b.mu.Unlock()
		respond(w, 409, reply{Status: "rejected", Message: "Printer is busy. Wait for the last receipt."})
		return
	}
	b.results[job.ID] = reply{Status: "sending", Message: "Check the Windows print queue before retrying."}
	b.mu.Unlock()
	id, er := b.spool(raw)
	v := reply{Status: "queued", JobID: id, LengthMM: float64(job.Height) / dotsPerMM, Cut: b.cut}
	if b.preview {
		v.Status = "validated"
	}
	if er != nil {
		v = reply{Status: "unknown", Message: "Windows did not confirm the job. Check the queue and printer before reprinting."}
		log.Printf("Printer error: %v", er)
	}
	b.mu.Lock()
	b.results[job.ID] = v
	b.mu.Unlock()
	respond(w, 200, v)
}
func (b *bridge) muPrintAvailable() bool {
	for _, r := range b.results {
		if r.Status == "sending" {
			return false
		}
	}
	return true
}
func main() {
	printer := flag.String("printer", "RETSOL RPT82", "Exact Windows print queue name")
	cut := flag.Bool("cut", false, "Send partial-cut command after the receipt (after hardware check)")
	preview := flag.Bool("preview-only", false, "Validate receipt without submitting a Windows print job")
	testOrigin := flag.String("test-origin", "", "Allow one additional HTTP loopback origin in preview-only mode")
	proof := flag.String("proof", "", "Hardware test only: short or long")
	flag.Parse()
	if *testOrigin != "" && (!*preview || !regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]{2,5}$`).MatchString(*testOrigin)) {
		log.Fatal("test-origin is for loopback preview only")
	}
	if strings.TrimSpace(*printer) == "" {
		log.Fatal("printer queue is required")
	}
	data := make([]byte, 24)
	if _, err := rand.Read(data); err != nil {
		log.Fatal(err)
	}
	token := base64.RawURLEncoding.EncodeToString(data)
	spool := func(p []byte) (uint32, error) { return spoolToWindows(*printer, p) }
	if *preview {
		spool = func([]byte) (uint32, error) { return 0, nil }
	}
	if *proof != "" {
		if *preview || (*proof != "short" && *proof != "long") {
			log.Fatal("choose short or long for a hardware proof")
		}
		height := 248
		if *proof == "long" {
			height = 888
		}
		fmt.Printf("Printer %s. This prints ONE calibration strip, approximately %.0f mm before the cutter lead. Type PRINT to confirm: ", *printer, float64(height)/dotsPerMM)
		line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		if strings.TrimSpace(line) != "PRINT" {
			fmt.Println("No print sent.")
			return
		}
		raster := make([]byte, widthDots/8*height)
		// Print horizontal ruler marks every 10 mm, with a longer first/last mark.
		for i := 8; i < height-8; i += 80 {
			for j := 8; j < 42; j++ {
				raster[i*(widthDots/8)+j] = 0xff
			}
		}
		for _, y := range []int{8, height - 9} {
			for j := 3; j < widthDots/8-3; j++ {
				raster[y*(widthDots/8)+j] = 0xff
				raster[(y+1)*(widthDots/8)+j] = 0xff
			}
		}
		raw, err := receiptBytes(receiptJob{Width: widthDots, Height: height, Raster: raster}, *cut)
		if err != nil {
			log.Fatal(err)
		}
		id, err := spool(raw)
		if err != nil {
			log.Fatalf("Job not confirmed; check the Windows queue: %v", err)
		}
		fmt.Printf("Windows job %d queued. Check the strip and cutter.\n", id)
		return
	}

	h := &bridge{token: token, testOrigin: *testOrigin, cut: *cut, preview: *preview, spool: spool, results: map[string]reply{}}
	ln, err := net.Listen("tcp4", address)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("NM Mart Direct Print\nPrinter: %s\nPreview only: %t, cut requested: %t\nPairing code (enter only into the NM Mart admin panel on this PC):\n%s\nKeep this window open. Close it to stop.\n", *printer, *preview, *cut, token)
	server := http.Server{Handler: h, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 18 * time.Second, MaxHeaderBytes: 8192}
	log.Fatal(server.Serve(ln))
}
