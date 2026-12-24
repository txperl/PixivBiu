package api

import (
	"bytes"
	"compress/flate"
	"encoding/base64"
	"io"
	"strings"
	"sync"
)

// GetSpecJSON returns the bundled OpenAPI document. Callers must treat the
// cached bytes as read-only.
func GetSpecJSON() ([]byte, error) {
	return specJSON()
}

// Only documentation requests need to inflate the generated payload.
var specJSON = sync.OnceValues(func() ([]byte, error) {
	data, err := base64.StdEncoding.DecodeString(strings.Join(swaggerSpec, ""))
	if err != nil {
		return nil, err
	}
	r := flate.NewReader(bytes.NewReader(data))
	defer r.Close()
	return io.ReadAll(r)
})
