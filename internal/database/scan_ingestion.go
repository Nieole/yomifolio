package database

import (
	"context"
	"time"
)

// ScanIngestionWrite is the batch's series, book, evidence and append-only association capability.
// It cannot read or mutate unrelated features or expose a database handle. Its reads see the
// batch's own writes, so a series' current row and source records are read as the update sees them.
type ScanIngestionWrite interface {
	HasBookPath(context.Context, string) (bool, error)
	RecordArrival(context.Context, int64, string, string, string) error
	GetSeries(context.Context, int64) (Series, error)
	GetSeriesMetadataProvenance(context.Context, int64) ([]SeriesMetadataProvenance, error)
	UpsertSeriesByPath(context.Context, UpsertSeriesByPathParams) (Series, error)
	RehomeBookPath(context.Context, RehomeBookPathParams) (int64, error)
	UpsertBookByPath(context.Context, UpsertBookByPathParams) (Book, error)
	UpsertBookByPathKeepingPagesAndCover(context.Context, UpsertBookByPathKeepingPagesAndCoverParams) (Book, error)
	UpdateBookIdentity(context.Context, UpdateBookIdentityParams) error
	UpsertTag(context.Context, string) (Tag, error)
	LinkSeriesTag(context.Context, LinkSeriesTagParams) error
	UpsertAuthor(context.Context, UpsertAuthorParams) (Author, error)
	LinkSeriesAuthor(context.Context, LinkSeriesAuthorParams) error
}

// WithScanIngestion keeps the callback's capability scoped to one SQLite write transaction.
func (s *SqlStore) WithScanIngestion(ctx context.Context, apply func(ScanIngestionWrite) error) error {
	return s.ExecTx(ctx, func(q *Queries) error { return apply(scanIngestionWrite{q: q}) })
}

type scanIngestionWrite struct{ q *Queries }

func (tx scanIngestionWrite) GetSeries(ctx context.Context, id int64) (Series, error) {
	return tx.q.GetSeries(ctx, id)
}
func (tx scanIngestionWrite) GetSeriesMetadataProvenance(ctx context.Context, seriesID int64) ([]SeriesMetadataProvenance, error) {
	return tx.q.GetSeriesMetadataProvenance(ctx, seriesID)
}

func (tx scanIngestionWrite) UpsertSeriesByPath(ctx context.Context, p UpsertSeriesByPathParams) (Series, error) {
	return tx.q.UpsertSeriesByPath(ctx, p)
}
func (tx scanIngestionWrite) RehomeBookPath(ctx context.Context, p RehomeBookPathParams) (int64, error) {
	return tx.q.RehomeBookPath(ctx, p)
}
func (tx scanIngestionWrite) UpsertBookByPath(ctx context.Context, p UpsertBookByPathParams) (Book, error) {
	return tx.q.UpsertBookByPath(ctx, p)
}
func (tx scanIngestionWrite) UpsertBookByPathKeepingPagesAndCover(ctx context.Context, p UpsertBookByPathKeepingPagesAndCoverParams) (Book, error) {
	return tx.q.UpsertBookByPathKeepingPagesAndCover(ctx, p)
}
func (tx scanIngestionWrite) UpdateBookIdentity(ctx context.Context, p UpdateBookIdentityParams) error {
	return tx.q.UpdateBookIdentity(ctx, p)
}
func (tx scanIngestionWrite) UpsertTag(ctx context.Context, p string) (Tag, error) {
	return tx.q.UpsertTag(ctx, p)
}
func (tx scanIngestionWrite) LinkSeriesTag(ctx context.Context, p LinkSeriesTagParams) error {
	return tx.q.LinkSeriesTag(ctx, p)
}
func (tx scanIngestionWrite) UpsertAuthor(ctx context.Context, p UpsertAuthorParams) (Author, error) {
	return tx.q.UpsertAuthor(ctx, p)
}
func (tx scanIngestionWrite) LinkSeriesAuthor(ctx context.Context, p LinkSeriesAuthorParams) error {
	return tx.q.LinkSeriesAuthor(ctx, p)
}

func (tx scanIngestionWrite) HasBookPath(ctx context.Context, path string) (bool, error) {
	var exists bool
	err := tx.q.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM books WHERE path=?)", path).Scan(&exists)
	return exists, err
}

// RecordArrival accumulates committed chunks of the same scan, replacing the previous supplement.
func (tx scanIngestionWrite) RecordArrival(ctx context.Context, id int64, kind, scan, unit string) error {
	_, err := tx.q.db.ExecContext(ctx, `INSERT INTO series_arrivals(series_id,kind,scan,occurred,quantity,unit)
VALUES(?,?,?,?,1,?)
ON CONFLICT(series_id,kind) DO UPDATE SET
 scan=excluded.scan, occurred=excluded.occurred,
 quantity=CASE WHEN scan=excluded.scan THEN quantity+1 ELSE 1 END,
 unit=CASE WHEN scan=excluded.scan AND unit<>excluded.unit THEN 'book' ELSE excluded.unit END`, id, kind, scan, time.Now().UnixNano(), unit)
	return err
}
