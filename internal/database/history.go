package database

import (
	"context"
	"database/sql"
)

type HistoryRow struct {
	SeriesID, BookID      int64
	Series, Library, Book string
	Completed             bool
	At                    sql.NullTime
	Basis, Read, Marked   sql.NullInt64
}

// HistoryPage selects whole series before expanding them. The totals row also covers an empty page.
func (s *SqlStore) HistoryPage(ctx context.Context, userID int64, search, status string, limit, offset int) ([]HistoryRow, int, error) {
	rows, err := s.db.QueryContext(ctx, `
 WITH entries AS (
 SELECT b.series_id,b.id,b.name,b.title,p.last_read_at,x.changed_at_ns,h.read_ns,h.marked_ns,
 COALESCE(x.changed_at_ns,unixepoch(substr(p.last_read_at,1,19),'utc')*1000000000) AS stamp
 FROM user_book_progress p JOIN books b ON b.id=p.book_id
 LEFT JOIN reading_position_basis x ON x.user_id=p.user_id AND x.book_id=p.book_id
 LEFT JOIN reading_history_sources h ON h.user_id=p.user_id AND h.book_id=p.book_id
 WHERE p.user_id=?1 AND p.last_read_at IS NOT NULL
 ), matched AS (
 SELECT s.id,COALESCE(NULLIF(s.title,''),s.name) AS series,l.name AS library,MAX(e.stamp) AS latest,
 NOT EXISTS (SELECT 1 FROM books b LEFT JOIN user_book_progress p ON p.user_id=?1 AND p.book_id=b.id
 WHERE b.series_id=s.id AND NOT COALESCE(p.is_read,0) AND (b.page_count<=0 OR COALESCE(p.last_read_page,0)<b.page_count)) AS completed
 FROM entries e JOIN series s ON e.series_id=s.id JOIN libraries l ON l.id=s.library_id
 GROUP BY s.id
 HAVING (?3='' OR completed=(?3='completed'))
 AND (?2='' OR instr(lower(s.name||char(10)||COALESCE(s.title,'')||char(10)||l.name),lower(?2))
      OR MAX(instr(lower(e.name||char(10)||COALESCE(e.title,'')),lower(?2))))
 ), page AS (
 SELECT * FROM matched ORDER BY latest DESC,id ASC LIMIT ? OFFSET ?
 )
 SELECT t.total,page.id,page.series,page.library,page.completed,e.id,COALESCE(NULLIF(e.title,''),e.name),e.last_read_at,e.changed_at_ns,e.read_ns,e.marked_ns
 FROM (SELECT count(*) AS total FROM matched) t LEFT JOIN page ON TRUE LEFT JOIN entries e ON e.series_id=page.id
 ORDER BY page.latest DESC,page.id ASC,e.stamp DESC,e.id ASC`, userID, search, status, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var total int
	var result []HistoryRow
	for rows.Next() {
		var r HistoryRow
		var id sql.NullInt64
		var name, library, book sql.NullString
		var completed sql.NullBool
		var bookID sql.NullInt64
		if err := rows.Scan(&total, &id, &name, &library, &completed, &bookID, &book, &r.At, &r.Basis, &r.Read, &r.Marked); err != nil {
			return nil, 0, err
		}
		if id.Valid {
			r.SeriesID = id.Int64
			r.Series = name.String
			r.Library = library.String
			r.Completed = completed.Bool
			r.BookID = bookID.Int64
			r.Book = book.String
			result = append(result, r)
		}
	}
	return result, total, rows.Err()
}
