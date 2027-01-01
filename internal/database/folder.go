package database

import (
	"context"
	"io/fs"
	"path/filepath"
	"sort"
	"strings"
)

type FolderEntry struct {
	Name             string
	Directory        bool
	BookID, SeriesID int64
}

// ValidFolder accepts the empty root or a slash-separated catalogue path.
func ValidFolder(path string) bool {
	return path == "" || (path != "." && fs.ValidPath(path) && !strings.ContainsAny(path, "\\\x00") && (len(path) < 2 || path[1] != ':'))
}

// BrowseFolder projects recorded paths only. The first book by ID supplies each directory cover.
func (q *Queries) BrowseFolder(ctx context.Context, id int64, folder string, limit, offset int) ([]FolderEntry, int, error) {
	rows, err := q.db.QueryContext(ctx, `SELECT l.path,coalesce(b.id,0),coalesce(b.series_id,0),coalesce(b.path,'')
 FROM libraries l LEFT JOIN books b ON b.library_id=l.id WHERE l.id=? ORDER BY b.id`, id)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	prefix := ""
	if folder != "" {
		prefix = folder + "/"
	}
	found := false
	entries := []FolderEntry{}
	dirs := map[string]bool{}
	for rows.Next() {
		var root, path string
		var entry FolderEntry
		if err := rows.Scan(&root, &entry.BookID, &entry.SeriesID, &path); err != nil {
			return nil, 0, err
		}
		found = true
		if entry.BookID == 0 || !filepath.IsAbs(root) || filepath.Clean(path) != path {
			continue
		}
		rel, err := filepath.Rel(root, path)
		rel = filepath.ToSlash(rel)
		if err != nil || !ValidFolder(rel) || !strings.HasPrefix(rel, prefix) {
			continue
		}
		entry.Name, _, entry.Directory = strings.Cut(strings.TrimPrefix(rel, prefix), "/")
		if entry.Directory {
			if dirs[entry.Name] {
				continue
			}
			dirs[entry.Name] = true
		}
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	if !found {
		return nil, 0, ErrLibraryNotFound
	}
	sort.SliceStable(entries, func(i, j int) bool { return entries[i].Name < entries[j].Name })
	total := len(entries)
	return entries[min(offset, total):min(offset+limit, total)], total, nil
}
