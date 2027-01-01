package database

import "context"

type LibraryRank struct {
	Position int
	Pinned   bool
}

// Before the first explicit order, promote frequently read libraries by active book-days
// when the directory exceeds the six-card home preview.
func (s *SqlStore) LibraryRanks(ctx context.Context, userID int64) (map[int64]LibraryRank, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT library_id,position,pinned FROM user_library_order WHERE user_id=?1
 UNION ALL
 SELECT s.library_id,-COUNT(*),0
 FROM user_reading_activity a JOIN books b ON b.id=a.book_id JOIN series s ON s.id=b.series_id
 WHERE a.user_id=?1 AND (SELECT COUNT(*) FROM libraries)>6
 AND NOT EXISTS (SELECT 1 FROM user_library_order WHERE user_id=?1)
 GROUP BY s.library_id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ranks := map[int64]LibraryRank{}
	for rows.Next() {
		var id int64
		var rank LibraryRank
		if err := rows.Scan(&id, &rank.Position, &rank.Pinned); err != nil {
			return nil, err
		}
		ranks[id] = rank
	}
	return ranks, rows.Err()
}

func (s *SqlStore) SaveLibraryOrder(ctx context.Context, userID int64, order []int64, pinnedCount int) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM user_library_order WHERE user_id=?", userID); err != nil {
		return err
	}
	for pos, id := range order {
		if _, err = tx.ExecContext(ctx, `INSERT INTO user_library_order(user_id,library_id,position,pinned) VALUES(?,?,?,?)`, userID, id, pos, pos < pinnedCount); err != nil {
			return err
		}
	}
	return tx.Commit()
}
