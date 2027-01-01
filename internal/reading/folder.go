package reading

import (
	"context"
	"database/sql"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"yomifolio/internal/database"
)

var ErrSeriesNotFound = errors.New("series not found")
var ErrFolderNotFound = errors.New("folder not found")
var ErrFolderOffline = errors.New("folder storage offline")

type FolderStore interface {
	BrowseFolder(context.Context, int64, string, int, int) ([]database.FolderEntry, int, error)
	GetLibrary(context.Context, int64) (database.Library, error)
	GetSeries(context.Context, int64) (database.Series, error)
	ListBooksBySeries(context.Context, int64) ([]database.Book, error)
}
type FolderResult struct {
	Page, Total int
	Folder      string
	FocusBookID int64
	Items       []database.FolderEntry
}

func BrowseFolder(ctx context.Context, store FolderStore, id int64, folder string, seriesID int64, page, limit int) (FolderResult, error) {
	var out FolderResult
	var err error
	if seriesID != 0 {
		folder, out.FocusBookID, err = locateSeries(ctx, store, id, seriesID)
		if err != nil {
			return out, err
		}
		out.Folder = folder
	}
	count := limit
	if out.FocusBookID != 0 {
		count = math.MaxInt
	}
	rows, total, err := store.BrowseFolder(ctx, id, folder, count, (page-1)*limit)
	if err != nil {
		return out, err
	}
	if folder != "" && total == 0 {
		return out, ErrFolderNotFound
	}
	if out.FocusBookID != 0 {
		i := slices.IndexFunc(rows, func(row database.FolderEntry) bool { return !row.Directory && row.BookID == out.FocusBookID })
		if i < 0 {
			return out, ErrBookNotFound
		}
		out.Page = i/limit + 1
		first := (out.Page - 1) * limit
		rows = rows[first:min(first+limit, total)]
	}
	out.Items, out.Total = rows, total
	return out, nil
}

func locateSeries(ctx context.Context, store FolderStore, id, seriesID int64) (string, int64, error) {
	series, err := store.GetSeries(ctx, seriesID)
	if errors.Is(err, sql.ErrNoRows) || err == nil && series.LibraryID != id {
		return "", 0, ErrSeriesNotFound
	}
	if err != nil {
		return "", 0, err
	}
	lib, err := database.LibraryFound(store.GetLibrary(ctx, id))
	if err != nil {
		return "", 0, err
	}
	books, err := store.ListBooksBySeries(ctx, seriesID)
	if err != nil {
		return "", 0, err
	}
	if !filepath.IsAbs(lib.Path) {
		return "", 0, ErrBookNotFound
	}
	root, err := os.OpenRoot(lib.Path)
	if err != nil {
		return "", 0, ErrFolderOffline
	}
	defer root.Close()
	for _, book := range books {
		rel, err := filepath.Rel(lib.Path, book.Path)
		rel = filepath.ToSlash(rel)
		if err != nil || book.LibraryID != id || filepath.Clean(book.Path) != book.Path || !database.ValidFolder(rel) {
			continue
		}
		folder, _, nested := strings.Cut(rel, "/")
		if nested && filepath.Join(lib.Path, folder) != series.Path {
			continue
		}
		if info, err := root.Stat(filepath.FromSlash(rel)); err != nil || !info.Mode().IsRegular() {
			continue
		}
		if !nested {
			return "", book.ID, nil
		}
		return folder, 0, nil
	}
	return "", 0, ErrBookNotFound
}
