package database

import (
	"context"
	"database/sql"
	"errors"
)

// LibraryHasRecords includes detached book rows as well as series identities.
func (s *SqlStore) LibraryHasRecords(ctx context.Context, id int64) (bool, error) {
	var populated bool
	err := s.DB().QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM series WHERE library_id=?) OR EXISTS(SELECT 1 FROM books WHERE library_id=?)`, id, id).Scan(&populated)
	return populated, err
}

// LibraryImpact counts indexed records across readers, including books outside a series.
type LibraryImpact struct {
	ID                                    int64
	Name, Path                            string
	Protected                             bool
	Series, Books, CustomFields, Progress int64
}

func (s *SqlStore) LibraryRemovalImpact(ctx context.Context, id int64) (LibraryImpact, error) {
	var row LibraryImpact
	err := s.DB().QueryRowContext(ctx, `
 WITH target_series AS (SELECT id FROM series WHERE library_id=?1),
 target_books AS (SELECT id FROM books WHERE library_id=?1 OR series_id IN target_series)
 SELECT id,name,path,EXISTS(SELECT 1 FROM library_relocation_protection WHERE library_id=?1),
 (SELECT count(*) FROM target_series),
 (SELECT count(*) FROM target_books),
 (SELECT count(*) FROM series_custom_fields WHERE series_id IN target_series),
 (SELECT count(*) FROM user_book_progress WHERE book_id IN target_books)
 FROM libraries WHERE id=?1`, id).Scan(&row.ID, &row.Name, &row.Path, &row.Protected, &row.Series, &row.Books, &row.CustomFields, &row.Progress)
	if errors.Is(err, sql.ErrNoRows) {
		return row, ErrLibraryNotFound
	}
	return row, err
}
