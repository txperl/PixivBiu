// Package httpclient builds the outbound HTTP transports shared by the Pixiv
// API client, the image proxy and the download worker, so all three detect
// stalled or half-dead connections the same way.
package httpclient

import (
	"net"
	"net/http"
	"net/url"
	"time"
)

// Transport timeouts. They bound connection setup and the wait for response
// headers only; a whole-request cap (http.Client.Timeout) stays a per-caller
// decision because downloads legitimately stream for minutes.
const (
	dialTimeout           = 10 * time.Second
	tlsHandshakeTimeout   = 10 * time.Second
	responseHeaderTimeout = 20 * time.Second
	idleConnTimeout       = 90 * time.Second
	keepAlive             = 30 * time.Second

	// HTTP/2 health checks. Without them a connection left half-open by laptop
	// sleep or a network change keeps receiving new streams until each request
	// times out; with them it is detected and replaced within ~45s, usually on
	// the first request after wake.
	h2ReadIdleTimeout = 30 * time.Second
	h2PingTimeout     = 15 * time.Second
)

// ProxyMode chooses how NewTransport routes requests when no explicit proxy
// URL is given.
type ProxyMode int

const (
	// NoEnvProxy connects directly when no explicit proxy URL is set.
	NoEnvProxy ProxyMode = iota
	// EnvProxy falls back to HTTP(S)_PROXY / NO_PROXY, like http.DefaultTransport.
	EnvProxy
)

// NewTransport returns a transport with bounded dial, TLS, response-header and
// idle timeouts plus HTTP/2 health pings. proxy, when non-nil, routes every
// request through it and takes precedence over mode.
func NewTransport(proxy *url.URL, mode ProxyMode, maxIdlePerHost int) *http.Transport {
	tr := &http.Transport{
		DialContext:           (&net.Dialer{Timeout: dialTimeout, KeepAlive: keepAlive}).DialContext,
		ForceAttemptHTTP2:     true,
		TLSHandshakeTimeout:   tlsHandshakeTimeout,
		ResponseHeaderTimeout: responseHeaderTimeout,
		ExpectContinueTimeout: time.Second,
		IdleConnTimeout:       idleConnTimeout,
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   maxIdlePerHost,
		HTTP2: &http.HTTP2Config{
			SendPingTimeout: h2ReadIdleTimeout,
			PingTimeout:     h2PingTimeout,
		},
	}
	switch {
	case proxy != nil:
		tr.Proxy = http.ProxyURL(proxy)
	case mode == EnvProxy:
		tr.Proxy = http.ProxyFromEnvironment
	}
	return tr
}

// Tune applies the idle and response-header limits to a transport built
// elsewhere (the SNI-bypass client), without touching its dialer or TLS setup.
func Tune(tr *http.Transport, maxIdlePerHost int) {
	if tr.ResponseHeaderTimeout == 0 {
		tr.ResponseHeaderTimeout = responseHeaderTimeout
	}
	if tr.IdleConnTimeout == 0 {
		tr.IdleConnTimeout = idleConnTimeout
	}
	if tr.MaxIdleConnsPerHost < maxIdlePerHost {
		tr.MaxIdleConnsPerHost = maxIdlePerHost
	}
}
