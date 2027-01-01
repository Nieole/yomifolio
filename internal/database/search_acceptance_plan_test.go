package database

import (
	"context"
	"database/sql"
	"os"
	"strings"
	"testing"
)

// Explain the exact statements used by production on a disposable upgraded
// copy of the frozen mother database. Virtual-table MATCH scans and scans of
// materialized candidate sets are not full catalogue scans.
func TestSearchAcceptanceQueryPlan(t *testing.T) {
	path := os.Getenv("SEARCH_ACCEPTANCE_PLAN_DB")
	if path == "" {
		t.Skip("opt-in frozen database query plan")
	}
	if err := Migrate(path); err != nil {
		t.Fatal(err)
	}
	s, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, q := range []string{"海", "海贼", "海贼王", "孤星Atlas"} {
		for _, kind := range []string{"series", "book"} {
			for _, deep := range []bool{false, true} {
				var after *GlobalSearchKey
				if deep {
					after = &GlobalSearchKey{SearchMatchRank: SearchMatchRank{Tier: 1, Extra: 12}, ID: 19000, Kind: 1}
					if kind == "book" {
						after.Kind = 0
						after.ID = 190000
					}
				}
				query, args := globalSeriesStatement(q, 21, after)
				if kind == "book" {
					query, args = globalBooksStatement(q, 21, after)
				}
				rows, err := s.DB().QueryContext(context.Background(), "EXPLAIN QUERY PLAN "+query, args...)
				if err != nil {
					t.Fatal(err)
				}
				t.Logf("query=%q target=%s deep=%v", q, kind, deep)
				for rows.Next() {
					var id, parent, unused int
					var detail string
					if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
						t.Fatal(err)
					}
					t.Log(detail)
				}
				if err := rows.Err(); err != nil {
					t.Fatal(err)
				}
				rows.Close()
				if kind == "book" {
					query, args = hydrateBookRanks([]GlobalSearchKey{{ID: 1, Kind: 0, SearchMatchRank: SearchMatchRank{Tier: 1, Extra: 12}}})
					rows, err = s.DB().QueryContext(context.Background(), "EXPLAIN QUERY PLAN "+query, args...)
					if err != nil {
						t.Fatal(err)
					}
					for rows.Next() {
						var id, parent, unused int
						var detail string
						if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
							t.Fatal(err)
						}
						t.Log("hydrate:", detail)
					}
					if err := rows.Err(); err != nil {
						t.Fatal(err)
					}
					rows.Close()
				}
			}
		}
	}
}

type cataloguePlan struct {
	*sql.DB
	t       *testing.T
	index   string
	checked int
}

func (p *cataloguePlan) explain(ctx context.Context, q string, args ...any) {
	p.t.Helper()
	rows, err := p.DB.QueryContext(ctx, "EXPLAIN QUERY PLAN "+q, args...)
	if err != nil {
		p.t.Fatal(err)
	}
	defer rows.Close()
	var plan string
	for rows.Next() {
		var a, b, c int
		var detail string
		if err := rows.Scan(&a, &b, &c, &detail); err != nil {
			p.t.Fatal(err)
		}
		plan += detail + "\n"
	}
	if err := rows.Err(); err != nil {
		p.t.Fatal(err)
	}
	for _, target := range []string{"series", "book"} {
		if !strings.Contains(plan, target+p.index+" VIRTUAL TABLE INDEX") {
			p.t.Errorf("missing %s%s in %s", target, p.index, plan)
		}
	}
	p.checked++
}
func (p *cataloguePlan) QueryRowContext(ctx context.Context, q string, args ...any) *sql.Row {
	p.explain(ctx, q, args...)
	return p.DB.QueryRowContext(ctx, q, args...)
}
func (p *cataloguePlan) QueryContext(ctx context.Context, q string, args ...any) (*sql.Rows, error) {
	p.explain(ctx, q, args...)
	return p.DB.QueryContext(ctx, q, args...)
}
func TestCatalogueSearchPlan(t *testing.T) {
	s := newExecTxTestStore(t)
	seedGramSearchLibrary(t, s)
	for word, index := range map[string]string{"海贼": "_gram_fts", "海贼王": "_search_fts"} {
		p := &cataloguePlan{DB: s.DB(), t: t, index: index}
		books, total, err := New(p).SearchBooksPaged(t.Context(), BookFilters{Keyword: word}, 1, 1)
		if err != nil || total < 2 || len(books) != 1 || p.checked < 2 {
			t.Fatal(word, err, total, books, p.checked)
		}
	}
}
