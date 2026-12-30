package database

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"yomifolio/internal/booksort"
)

type seriesOrderBookRow struct {
	id             int64
	volume         string
	name           string
	title          sql.NullString
	number         sql.NullString
	sortNumber     sql.NullFloat64
	fileModifiedAt time.Time
	manualOrder    sql.NullInt64
	canonicalOrder int64
	sortChanged    bool
}

func (r seriesOrderBookRow) toBooksortBook() booksort.Book {
	var title, number string
	if r.title.Valid {
		title = r.title.String
	}
	if r.number.Valid {
		number = r.number.String
	}
	return booksort.Book{
		ID:             r.id,
		Volume:         r.volume,
		Name:           r.name,
		Title:          title,
		Number:         number,
		SortNumber:     r.sortNumber,
		FileModifiedAt: r.fileModifiedAt,
		ManualOrder:    r.manualOrder,
	}
}

// ExtractBookSortNumber extracts the semantic sort number for a book row from its filename,
// falling back to title. It returns an invalid NullFloat64 (SQL NULL) when unnumbered.
func ExtractBookSortNumber(name string, title sql.NullString) sql.NullFloat64 {
	if label := strings.TrimSpace(name); label != "" {
		if val, ok := booksort.ExtractSortNumber(label); ok {
			return sql.NullFloat64{Float64: val, Valid: true}
		}
	}
	if title.Valid {
		if label := strings.TrimSpace(title.String); label != "" {
			if val, ok := booksort.ExtractSortNumber(label); ok {
				return sql.NullFloat64{Float64: val, Valid: true}
			}
		}
	}
	return sql.NullFloat64{Valid: false}
}

func nullFloatEqual(a, b sql.NullFloat64) bool {
	if a.Valid != b.Valid {
		return false
	}
	if !a.Valid {
		return true
	}
	return a.Float64 == b.Float64
}

func loadSeriesOrderBooks(ctx context.Context, db DBTX, seriesID int64) ([]seriesOrderBookRow, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT id, volume, name, title, number, sort_number, file_modified_at, manual_order, canonical_order
		FROM books
		WHERE series_id = ?
	`, seriesID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []seriesOrderBookRow
	for rows.Next() {
		var r seriesOrderBookRow
		if err := rows.Scan(
			&r.id,
			&r.volume,
			&r.name,
			&r.title,
			&r.number,
			&r.sortNumber,
			&r.fileModifiedAt,
			&r.manualOrder,
			&r.canonicalOrder,
		); err != nil {
			return nil, err
		}
		items = append(items, r)
	}
	return items, rows.Err()
}

// RefreshSeriesBookOrderTx recomputes books.canonical_order for seriesID using series.book_sort_mode
// and refreshes series_stats within the caller's transaction (or DB connection).
func RefreshSeriesBookOrderTx(ctx context.Context, q *Queries, seriesID int64) error {
	if seriesID <= 0 {
		return nil
	}
	var rawMode string
	err := q.db.QueryRowContext(ctx, `SELECT book_sort_mode FROM series WHERE id = ?`, seriesID).Scan(&rawMode)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	items, err := loadSeriesOrderBooks(ctx, q.db, seriesID)
	if err != nil {
		return err
	}
	mode := booksort.NormalizeMode(rawMode)
	booksort.SortSlice(mode, items, seriesOrderBookRow.toBooksortBook)

	for i, item := range items {
		nextOrder := int64(i + 1)
		if item.canonicalOrder != nextOrder {
			if _, err := q.db.ExecContext(ctx,
				`UPDATE books SET canonical_order = ? WHERE id = ?`,
				nextOrder, item.id,
			); err != nil {
				return err
			}
		}
	}

	_, err = q.db.ExecContext(ctx, refreshSeriesStatsStatement("s.id = ?"), seriesID)
	return err
}

// ErrInvalidBookSortMode is returned when a series book sort mode is not one of the known modes.
var ErrInvalidBookSortMode = errors.New("invalid series book sort mode")

// RefreshSeriesBookOrder recomputes books.canonical_order according to series.book_sort_mode
// and refreshes series_stats atomically.
func (s *SqlStore) RefreshSeriesBookOrder(ctx context.Context, seriesID int64) error {
	if seriesID <= 0 {
		return nil
	}
	return s.ExecTx(ctx, func(q *Queries) error {
		return RefreshSeriesBookOrderTx(ctx, q, seriesID)
	})
}

// UpdateSeriesBookSortMode updates series.book_sort_mode inside a transaction, snapshots the
// current effective order into books.manual_order (step 10 per volume) when switching from an
// automatic mode to manual without an existing manual order, preserves existing manual_order when
// switching back to an automatic mode, and refreshes books.canonical_order and series_stats.
func (s *SqlStore) UpdateSeriesBookSortMode(ctx context.Context, seriesID int64, mode booksort.Mode) (Series, error) {
	parsed, ok := booksort.ParseMode(string(mode))
	if !ok {
		return Series{}, ErrInvalidBookSortMode
	}
	var updated Series
	err := s.ExecTx(ctx, func(q *Queries) error {
		series, err := q.GetSeries(ctx, seriesID)
		if err != nil {
			return err
		}
		currentMode := booksort.NormalizeMode(series.BookSortMode)
		if currentMode != booksort.ModeManual && parsed == booksort.ModeManual {
			if err := snapshotSeriesManualOrderIfUnsetTx(ctx, q.db, seriesID, currentMode); err != nil {
				return err
			}
		}
		if _, err := q.db.ExecContext(ctx, `UPDATE series SET book_sort_mode = ? WHERE id = ?`, string(parsed), seriesID); err != nil {
			return err
		}
		if err := RefreshSeriesBookOrderTx(ctx, q, seriesID); err != nil {
			return err
		}
		series.BookSortMode = string(parsed)
		updated = series
		return nil
	})
	if err != nil {
		return Series{}, err
	}
	return updated, nil
}

func snapshotSeriesManualOrderIfUnsetTx(ctx context.Context, db DBTX, seriesID int64, effectiveMode booksort.Mode) error {
	items, err := loadSeriesOrderBooks(ctx, db, seriesID)
	if err != nil || len(items) == 0 {
		return err
	}
	for _, item := range items {
		if item.manualOrder.Valid {
			return nil
		}
	}
	booksort.SortSlice(effectiveMode, items, seriesOrderBookRow.toBooksortBook)
	rankByVolume := make(map[string]int64)
	for _, item := range items {
		vol := strings.TrimSpace(item.volume)
		rankByVolume[vol]++
		manualOrder := rankByVolume[vol] * 10
		if _, err := db.ExecContext(ctx, `UPDATE books SET manual_order = ? WHERE id = ?`, manualOrder, item.id); err != nil {
			return err
		}
	}
	return nil
}

// backfillSeriesBookOrder recomputes books.sort_number and books.canonical_order across all series
// in bounded keyset batches. It preserves series.book_sort_mode and books.manual_order and is
// crash-safe and idempotent when re-run.
func backfillSeriesBookOrder(db *sql.DB) error {
	ctx := context.Background()
	const batchSize = 200
	var lastID int64

	type seriesRow struct {
		id   int64
		mode string
	}

	for {
		rows, err := db.QueryContext(ctx,
			`SELECT id, book_sort_mode FROM series WHERE id > ? ORDER BY id LIMIT ?`,
			lastID, batchSize)
		if err != nil {
			return err
		}
		batch := make([]seriesRow, 0, batchSize)
		for rows.Next() {
			var s seriesRow
			if err := rows.Scan(&s.id, &s.mode); err != nil {
				rows.Close()
				return err
			}
			lastID = s.id
			batch = append(batch, s)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(batch) == 0 {
			return nil
		}

		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		for _, series := range batch {
			items, err := loadSeriesOrderBooks(ctx, tx, series.id)
			if err != nil {
				_ = tx.Rollback()
				return err
			}
			for i := range items {
				nextSort := ExtractBookSortNumber(items[i].name, items[i].title)
				if !nullFloatEqual(items[i].sortNumber, nextSort) {
					items[i].sortNumber = nextSort
					items[i].sortChanged = true
				}
			}
			mode := booksort.NormalizeMode(series.mode)
			booksort.SortSlice(mode, items, seriesOrderBookRow.toBooksortBook)
			for i, item := range items {
				nextOrder := int64(i + 1)
				if item.sortChanged || item.canonicalOrder != nextOrder {
					if _, err := tx.ExecContext(ctx,
						`UPDATE books SET sort_number = ?, canonical_order = ? WHERE id = ?`,
						item.sortNumber, nextOrder, item.id,
					); err != nil {
						_ = tx.Rollback()
						return err
					}
				}
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}

		if len(batch) < batchSize {
			return nil
		}
	}
}
