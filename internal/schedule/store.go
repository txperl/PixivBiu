package schedule

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"

	"github.com/txperl/PixivBiu/internal/atomicfile"
)

// Store keeps the tasks and the archive in one JSON file, so a run's result
// and the works it queued are saved together.
type Store struct{ path string }

func NewStore(path string) *Store { return &Store{path: path} }

const storeVersion = 1

type snapshot struct {
	Version int     `json:"version"`
	Tasks   []*Task `json:"tasks"`
	Archive []int64 `json:"archive,omitempty"`
}

// Load reads the file. A missing or empty one is a first run.
func (s *Store) Load() (snapshot, error) {
	var snap snapshot
	data, err := os.ReadFile(s.path)
	if errors.Is(err, fs.ErrNotExist) || (err == nil && len(data) == 0) {
		return snap, nil
	}
	if err != nil {
		return snap, fmt.Errorf("read schedule store %q: %w", s.path, err)
	}
	if err := json.Unmarshal(data, &snap); err != nil {
		return snap, fmt.Errorf("parse schedule store %q: %w", s.path, err)
	}
	return snap, nil
}

func (s *Store) Save(snap snapshot) error {
	snap.Version = storeVersion
	data, err := json.Marshal(snap)
	if err != nil {
		return fmt.Errorf("marshal schedules: %w", err)
	}
	if err := atomicfile.Write(s.path, data); err != nil {
		return fmt.Errorf("save schedule store: %w", err)
	}
	return nil
}
