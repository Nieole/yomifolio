package database

import (
	"context"
	"database/sql"
)

// GlobalSearchKey is a bounded, text-free seek position shared by both types.
type GlobalSearchKey struct {
	SearchMatchRank
	Kind uint8
	ID   int64
}

type globalSearchReader interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func globalSearchSeek(after *GlobalSearchKey, kind uint8) (string, []any) {
	if after == nil {
		return "", nil
	}
	return `AND (r.tier,r.position,r.extra,?,r.id) > (?,?,?,?,?)`, []any{kind, after.Tier, after.Position, after.Extra, after.Kind, after.ID}
}

// SearchGlobalBatch reads each type's ordered successors in one read transaction.
// The authenticated catalogue policy grants every reader all libraries; no
// per-library ACL exists. Any future ACL must filter candidates before LIMIT.
func (s *SqlStore) SearchGlobalBatch(ctx context.Context, keyword, target string, limit int32, after *GlobalSearchKey) ([]BookSearchHit, []SeriesSearchHit, error) {
	keyword = NormalizeSearchText(keyword)
	if keyword == "" {
		return []BookSearchHit{}, []SeriesSearchHit{}, nil
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()
	var books []BookSearchHit
	var series []SeriesSearchHit
	if target != "series" {
		books, err = s.searchGlobalBooksSubstring(ctx, tx, keyword, limit, after)
		if err != nil {
			return nil, nil, err
		}
	}
	if target != "book" {
		series, err = s.searchGlobalSeriesSubstring(ctx, tx, keyword, limit, after)
		if err != nil {
			return nil, nil, err
		}
	}
	if err = tx.Commit(); err != nil {
		return nil, nil, err
	}
	return books, series, nil
}

type AuthorSearchHit struct {
	ID   int64
	Name string
	Rank SearchMatchRank
}

// SearchAuthorBatch groups credited names across roles before seeking. The
// destination filters by exact name, so distinct spellings remain separate.
func (s *SqlStore) SearchAuthorBatch(ctx context.Context, keyword string, limit int32, after *GlobalSearchKey) ([]AuthorSearchHit, error) {
	keyword = NormalizeSearchText(keyword)
	if keyword == "" {
		return nil, nil
	}
	seek, args := globalSearchSeek(after, 2)
	rows, err := s.db.QueryContext(ctx, `
 WITH names AS MATERIALIZED (
   SELECT min(a.id) AS id, a.name, search_normalize(a.name) AS field
   FROM authors a JOIN series_authors sa ON sa.author_id=a.id GROUP BY a.name
 ), ranked AS (
   SELECT id,name,CASE WHEN field=? THEN 0 ELSE 1 END AS tier,
   instr(field,?)-1 AS position,length(field)-length(?) AS extra
   FROM names WHERE instr(field,?)>0
 )
 SELECT id,name,tier,position,extra FROM ranked r WHERE 1=1 `+seek+`
 ORDER BY tier,position,extra,id LIMIT ?`, append(append([]any{keyword, keyword, keyword, keyword}, args...), limit)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var hits []AuthorSearchHit
	for rows.Next() {
		var h AuthorSearchHit
		if err := rows.Scan(&h.ID, &h.Name, &h.Rank.Tier, &h.Rank.Position, &h.Rank.Extra); err != nil {
			return nil, err
		}
		hits = append(hits, h)
	}
	return hits, rows.Err()
}
