package identification

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// RecheckReasonComicInfoSeries prefixes the recheck reason recorded for a contradicting
// ComicInfo series name; the clue itself follows the colon.
const RecheckReasonComicInfoSeries = "comicinfo_series:"

// ReviewArrival compares the ComicInfo series name of a book newly added to a series with the
// series' identification and marks the series needs-recheck when they contradict. It reads only
// local facts and changes only the recheck decision, never a conclusion or a series field.
// It reports whether it marked the series. Owner-reviewed, unidentified and already marked
// series, and an empty clue, are left as they are.
func (s *Service) ReviewArrival(ctx context.Context, seriesID int64, comicInfoSeries string) (bool, error) {
	clue := comparableName(comicInfoSeries)
	if clue == "" {
		return false, nil
	}
	var name string
	var reviewed, recheck sql.NullTime
	err := s.db.QueryRowContext(ctx, `SELECT s.name, d.owner_reviewed_at, d.recheck_at FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, seriesID).Scan(&name, &reviewed, &recheck)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil || reviewed.Valid || recheck.Valid {
		return false, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT source_title, original_name, aliases FROM series_identifications WHERE series_id=?`, seriesID)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	names := []string{name}
	identified := false
	for rows.Next() {
		var title, original, aliasesJSON string
		if err = rows.Scan(&title, &original, &aliasesJSON); err != nil {
			return false, err
		}
		identified = true
		var aliases []string
		_ = json.Unmarshal([]byte(aliasesJSON), &aliases)
		names = append(append(names, title, original), aliases...)
	}
	if err = rows.Err(); err != nil || !identified {
		return false, err
	}
	for _, n := range names {
		if known := comparableName(n); known != "" && (strings.Contains(known, clue) || strings.Contains(clue, known)) {
			return false, nil
		}
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO series_identification_decisions(series_id,recheck_at,recheck_reason) VALUES(?,?,?)
ON CONFLICT(series_id) DO UPDATE SET recheck_at=excluded.recheck_at, recheck_reason=excluded.recheck_reason
WHERE series_identification_decisions.recheck_at IS NULL AND series_identification_decisions.owner_reviewed_at IS NULL`,
		seriesID, s.now().UTC(), RecheckReasonComicInfoSeries+strings.TrimSpace(comicInfoSeries))
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// comparableName folds width, case, spacing and punctuation so that only letters and digits
// are compared.
func comparableName(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(norm.NFKC.String(s)) {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}
