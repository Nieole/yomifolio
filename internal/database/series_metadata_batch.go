package database

import (
	"context"
	"database/sql"
)

// SelectedSeries is an existing series of a selection and the library holding it.
type SelectedSeries struct {
	ID           int64
	LibraryID    int64
	Name         string
	LockedFields sql.NullString
}

// ExistingSeries returns each selected existing series once with its library, using batched SQL.
func (q *Queries) ExistingSeries(ctx context.Context, ids []int64) ([]SelectedSeries, error) {
	result := make([]SelectedSeries, 0, len(ids))
	seen := make(map[int64]bool, len(ids))
	err := sqlInBatches(ids, func(placeholders string, args []interface{}) error {
		rows, err := q.db.QueryContext(ctx, `SELECT id, library_id, name, locked_fields FROM series WHERE id IN (`+placeholders+`) ORDER BY id`, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var series SelectedSeries
			if err := rows.Scan(&series.ID, &series.LibraryID, &series.Name, &series.LockedFields); err != nil {
				return err
			}
			if !seen[series.ID] {
				result = append(result, series)
				seen[series.ID] = true
			}
		}
		return rows.Err()
	})
	return result, err
}

// SetSeriesStatusBatch updates only status for existing IDs, preserving the supplied value.
func (q *Queries) SetSeriesStatusBatch(ctx context.Context, ids []int64, status string) error {
	return sqlInBatches(ids, func(placeholders string, args []interface{}) error {
		_, err := q.db.ExecContext(ctx, `UPDATE series SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (`+placeholders+`)`, append([]interface{}{status}, args...)...)
		return err
	})
}

// SetSeriesPublisherBatch updates only publisher for existing IDs.
func (q *Queries) SetSeriesPublisherBatch(ctx context.Context, ids []int64, publisher string) error {
	return sqlInBatches(ids, func(placeholders string, args []interface{}) error {
		_, err := q.db.ExecContext(ctx, `UPDATE series SET publisher = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (`+placeholders+`)`, append([]interface{}{publisher}, args...)...)
		return err
	})
}

// LinkSeriesTagBatch links a tag to existing selected series, ignoring duplicate links.
func (q *Queries) LinkSeriesTagBatch(ctx context.Context, ids []int64, tagID int64) error {
	return sqlInBatches(ids, func(placeholders string, args []interface{}) error {
		_, err := q.db.ExecContext(ctx, `INSERT OR IGNORE INTO series_tags (series_id, tag_id) SELECT id, ? FROM series WHERE id IN (`+placeholders+`)`, append([]interface{}{tagID}, args...)...)
		return err
	})
}

// UnlinkSeriesTagByNameBatch removes a named tag from selected series.
func (q *Queries) UnlinkSeriesTagByNameBatch(ctx context.Context, ids []int64, name string) error {
	return sqlInBatches(ids, func(placeholders string, args []interface{}) error {
		_, err := q.db.ExecContext(ctx, `DELETE FROM series_tags WHERE series_id IN (`+placeholders+`) AND tag_id IN (SELECT id FROM tags WHERE name = ?)`, append(args, name)...)
		return err
	})
}

// TrySeriesEdit isolates one target. A broken savepoint must abort the outer transaction.
func (q *Queries) TrySeriesEdit(ctx context.Context, edit func() error) (bool, error) {
	if _, err := q.db.ExecContext(ctx, "SAVEPOINT series_edit"); err != nil {
		return false, err
	}
	ok := edit() == nil
	if !ok {
		if _, err := q.db.ExecContext(ctx, "ROLLBACK TO series_edit"); err != nil {
			return false, err
		}
	}
	_, err := q.db.ExecContext(ctx, "RELEASE series_edit")
	return ok, err
}
