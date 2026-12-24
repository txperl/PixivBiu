package main

import (
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/txperl/PixivBiu/internal/config"
)

// Docker pins the port in the environment, so the probe never needs to open
// settings or application state. Only a direct response from loopback counts.
func healthcheckExitCode() int {
	port := os.Getenv("PIXIVBIU_SERVER_PORT")
	if port == "" {
		port = strconv.Itoa(config.DefaultServerPort)
	}
	if n, err := strconv.ParseUint(port, 10, 16); err != nil || n == 0 {
		return 1
	}

	client := http.Client{
		Timeout: 3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Get("http://127.0.0.1:" + port + "/api/v1/health")
	if err != nil {
		return 1
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}
