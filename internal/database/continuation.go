package database

import "context"

// GetUserContinuations filters finished series before applying the dashboard limit.
func (s *SqlStore) GetUserContinuations(ctx context.Context, userID, limit int64) ([]GetRecentReadAllRow, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT s.name, s.id, b.id, b.name, b.title, p.last_read_at, p.last_read_page, b.page_count, COALESCE(sc.cover_path, ''), b.path
		FROM user_series_progress sp
		JOIN series s ON s.id = sp.series_id
		JOIN books last ON last.id = sp.last_read_book_id AND last.series_id = s.id
		JOIN user_book_progress lp ON lp.user_id = sp.user_id AND lp.book_id = last.id
		JOIN books b ON b.id = CASE
			WHEN lp.is_read OR (last.page_count > 0 AND lp.last_read_page >= last.page_count) THEN COALESCE((
				SELECT candidate.id FROM books candidate
				LEFT JOIN user_book_progress cp ON cp.user_id = sp.user_id AND cp.book_id = candidate.id
				WHERE candidate.series_id = s.id
				  AND (candidate.canonical_order, candidate.id) > (last.canonical_order, last.id)
				  AND NOT COALESCE(cp.is_read, 0)
				  AND (candidate.page_count <= 0 OR COALESCE(cp.last_read_page, 0) < candidate.page_count)
				ORDER BY candidate.canonical_order, candidate.id LIMIT 1
			), (
 SELECT partial.id FROM books partial JOIN user_book_progress pp ON pp.book_id=partial.id AND pp.user_id=sp.user_id
 WHERE partial.series_id=s.id AND NOT pp.is_read AND pp.last_read_page>0
 AND (partial.page_count<=0 OR pp.last_read_page<partial.page_count)
 ORDER BY pp.last_read_at DESC,partial.id DESC LIMIT 1
 ))
			WHEN lp.last_read_page > 0 THEN last.id
		END
		LEFT JOIN user_book_progress p ON p.user_id = sp.user_id AND p.book_id = b.id
		LEFT JOIN series_stats sc ON sc.series_id = s.id
		WHERE sp.user_id = ? AND sp.last_read_at IS NOT NULL
		ORDER BY sp.last_read_at DESC, s.name, s.id LIMIT ?`, userID, limit)
	if err != nil {
		return nil, err
	}
	return scanRecentBooks(rows)
}

type Sequel struct {
	SeriesID                                         int64
	Title, CoverPath, RelationType, SourceSeriesName string
}

// GetUserSequels only suggests unstarted titles related to a series this reader finished.
func (s *SqlStore) GetUserSequels(ctx context.Context, userID int64) ([]Sequel, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT target.id, target.name, COALESCE(sc.cover_path,''), r.relation_type, source.name
		FROM user_series_progress p
		JOIN series source ON source.id = p.series_id
		JOIN series_relations r ON r.source_series_id = source.id
		JOIN series target ON target.id = r.target_series_id
		LEFT JOIN series_stats sc ON sc.series_id = target.id
		LEFT JOIN user_series_progress next ON next.user_id = p.user_id AND next.series_id = target.id
		WHERE p.user_id = ? AND source.book_count > 0 AND p.completed_book_count >= source.book_count
		  AND target.book_count > 0 AND COALESCE(next.read_book_count,0) = 0
		  AND r.relation_type IN ('sequel','spinoff','side_story')
		ORDER BY p.last_read_at DESC, r.id LIMIT 10`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []Sequel
	for rows.Next() {
		var item Sequel
		if err := rows.Scan(&item.SeriesID, &item.Title, &item.CoverPath, &item.RelationType, &item.SourceSeriesName); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
