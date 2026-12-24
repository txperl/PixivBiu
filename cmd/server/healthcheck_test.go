package main

import (
	"context"
	"flag"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strconv"
	"testing"
	"time"
)

func TestHealthcheckCommand(t *testing.T) {
	if os.Getenv("PIXIVBIU_TEST_HEALTHCHECK") == "1" {
		// A directory is an invalid settings file. The probe must skip it.
		flag.CommandLine = flag.NewFlagSet("pixivbiu", flag.ExitOnError)
		os.Args = []string{"pixivbiu", "-healthcheck", "-config", ".", "-data-dir", "."}
		main()
		os.Exit(0)
	}

	for _, tc := range []struct{ status, want int }{
		{http.StatusOK, 0},
		{http.StatusNoContent, 1},
		{http.StatusFound, 1},
		{http.StatusServiceUnavailable, 1},
	} {
		t.Run(http.StatusText(tc.status), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodGet || r.RequestURI != "/api/v1/health" {
					t.Errorf("unexpected request: %s %s", r.Method, r.RequestURI)
					return
				}
				if tc.status == http.StatusFound {
					w.Header().Set("Location", "/")
				}
				w.WriteHeader(tc.status)
			}))
			defer server.Close()

			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestHealthcheckCommand$")
			cmd.Dir = t.TempDir()
			cmd.Env = append(os.Environ(), "PIXIVBIU_TEST_HEALTHCHECK=1",
				"PIXIVBIU_SERVER_PORT="+strconv.Itoa(tcpPort(server.Listener)))
			out, err := cmd.CombinedOutput()
			if cmd.ProcessState == nil || cmd.ProcessState.ExitCode() != tc.want || len(out) != 0 {
				t.Fatalf("want silent exit %d, got %v (%v): %s", tc.want, cmd.ProcessState, err, out)
			}
			if entries, err := os.ReadDir(cmd.Dir); err != nil || len(entries) != 0 {
				t.Fatalf("expected empty data directory, got %v (%v)", entries, err)
			}
		})
	}
}

func TestHealthcheckInvalidPort(t *testing.T) {
	for _, port := range []string{"0", "65536", "invalid", "4001/other"} {
		t.Setenv("PIXIVBIU_SERVER_PORT", port)
		if got := healthcheckExitCode(); got != 1 {
			t.Errorf("port %q: exit %d, want 1", port, got)
		}
	}
}
