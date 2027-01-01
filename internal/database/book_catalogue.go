package database

import (
	"context"
	"fmt"
)

type BookFilters struct {
	LibraryID   int64
	UserID      int64
	Metric      string
	Year, Month int
	Keyword     string
	Descending  bool
}

type CatalogueBook struct {
	ID, SeriesID, LibraryID                      int64
	Name, Title, SeriesName, LibraryName, Volume string
}

func (q *Queries) SearchBooksPaged(ctx context.Context, f BookFilters, limit, offset int) ([]CatalogueBook, int, error) {
	from := ` FROM books b JOIN series s ON s.id=b.series_id JOIN libraries l ON l.id=b.library_id WHERE 1=1`
	var args []any
	if f.LibraryID != 0 {
		from += " AND b.library_id=?"
		args = append(args, f.LibraryID)
	}
	switch f.Metric {
	case "started", "unread":
		started := "coalesce(b.is_read OR b.last_read_page > 0,0)"
		if f.UserID != 0 {
			started = "b.id IN (SELECT book_id" + startedFrom + ")"
			args = append(args, f.UserID)
		}
		if f.Metric == "unread" {
			started = "NOT (" + started + ")"
		}
		from += " AND " + started
	case "touched", "completed":
		lower, upper := PeriodDayKeys(f.Year, f.Month)
		if f.Metric == "completed" {
			from += " AND b.id IN (SELECT ubp.book_id" + completedFrom + ")"
		} else {
			from += " AND b.id IN (SELECT book_id" + touchedFrom + ")"
		}
		args = append(args, f.UserID, lower, upper)
	}
	if f.Keyword != "" {
		keyword := NormalizeSearchText(f.Keyword)
		if keyword == "" {
			return nil, 0, nil
		}
		from += ` AND (b.id IN (SELECT book_id FROM book_search_text WHERE instr(name,?) OR instr(title,?))
 OR b.series_id IN (SELECT series_id FROM series_search_text WHERE instr(name,?) OR instr(title,?)))`
		args = append(args, keyword, keyword, keyword, keyword)
	}
	var total int
	if err := q.db.QueryRowContext(ctx, "SELECT COUNT(*)"+from, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	const fields = `SELECT b.id,s.id,l.id,b.name,coalesce(b.title,''),s.name,l.name,b.volume`
	query := fields + from + fmt.Sprintf(" ORDER BY %s LIMIT ? OFFSET ?", bookCatalogueOrderClause(f.Descending))
	rows, err := q.db.QueryContext(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var books []CatalogueBook
	for rows.Next() {
		var b CatalogueBook
		if err := rows.Scan(&b.ID, &b.SeriesID, &b.LibraryID, &b.Name, &b.Title, &b.SeriesName, &b.LibraryName, &b.Volume); err != nil {
			return nil, 0, err
		}
		books = append(books, b)
	}
	return books, total, rows.Err()
}

func bookCatalogueOrderClause(descending bool) string {
	const title = `coalesce(nullif(trim(b.title),''),b.name) COLLATE NOCASE`
	if descending {
		return title + " DESC, b.id DESC"
	}
	return title + " ASC, b.id ASC"
}
