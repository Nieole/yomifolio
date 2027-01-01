package database

import "context"

// SetStaffPick checks library membership in the write itself. A missing row is skipped.
func (q *Queries) SetStaffPick(ctx context.Context, id, libraryID int64, pick bool) (bool, error) {
	result, err := q.db.ExecContext(ctx, "UPDATE series SET is_favorite=? WHERE id=? AND (?=0 OR library_id=?)", pick, id, libraryID, libraryID)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n > 0, err
}
