package scanner

import (
	"context"
	"errors"
	"io/fs"
	"path/filepath"
	"strings"

	"yomifolio/internal/config"
)

func archivePlacement(root, path string) (series, seriesPath, volume string) {
	rel, err := filepath.Rel(root, path)
	if err != nil {
		dir := filepath.Dir(path)
		return filepath.Base(dir), dir, ""
	}
	parts := strings.SplitN(rel, string(filepath.Separator), 3)
	series = parts[0]
	switch len(parts) {
	case 1:
		series = strings.TrimSuffix(series, filepath.Ext(series))
	case 3:
		volume = parts[1]
	}
	return series, filepath.Join(root, series), volume
}

// Placement describes an archive relative to the proposed library root.
type Placement struct {
	Path     string `json:"path"`
	Series   string `json:"series"`
	Volume   string `json:"volume"`
	Conflict bool   `json:"conflict"`
}

// PreviewResult counts directory entries inspected below the root, including non-archives.
type PreviewResult struct {
	Items   []Placement `json:"items"`
	Checked int         `json:"checked"`
	Sampled bool        `json:"sampled"`
}

// Preview lists candidate paths without opening archives or creating library records.
func Preview(ctx context.Context, root, formats string) (PreviewResult, error) {
	if strings.TrimSpace(root) == "" {
		return PreviewResult{}, fs.ErrInvalid
	}
	root = filepath.Clean(root)
	limit := errors.New("sample complete")
	checked := 0
	allowed := config.NewScanFormatSet(formats)
	items := []Placement{}
	roots := make(map[string]int)
	err := walkDirFollowingSymlinks(ctx, root, func(path string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			return err
		}
		if path == root {
			if !d.IsDir() {
				return fs.ErrInvalid
			}
			return nil
		}
		if checked == 1000 || (len(items) == 50 && !d.IsDir() && allowed.Matches(path)) {
			return limit
		}
		checked++
		if d.IsDir() {
			if filepath.Dir(path) == root {
				roots[d.Name()]++
			}
			return nil
		}
		if !allowed.Matches(path) {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		series, _, volume := archivePlacement(root, path)
		if filepath.Dir(path) == root {
			roots[series]++
		}
		items = append(items, Placement{Path: filepath.ToSlash(rel), Series: series, Volume: volume})
		return nil
	})
	for i, item := range items {
		items[i].Conflict = roots[item.Series] > 1
	}
	if err != nil && err != limit {
		return PreviewResult{}, err
	}
	return PreviewResult{Items: items, Checked: checked, Sampled: err == limit}, nil
}
