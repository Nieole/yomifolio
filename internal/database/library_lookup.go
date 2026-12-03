package database

import (
	"database/sql"
	"errors"
	"fmt"
)

// ErrLibraryNotFound means the library asked for does not exist.
var ErrLibraryNotFound = errors.New("library not found")

// LibraryFound passes a GetLibrary answer on, a missing row as ErrLibraryNotFound: a use case returns
// that, not a bare sql.ErrNoRows, so callers tell a missing library from any other missing row.
func LibraryFound(lib Library, err error) (Library, error) {
	if errors.Is(err, sql.ErrNoRows) {
		return lib, fmt.Errorf("%w: %w", ErrLibraryNotFound, err)
	}
	return lib, err
}
