package database

import (
	"context"
	"encoding/json"
)

// CollectionCreateWrite supplies only named collection creation and member validation.
type CollectionCreateWrite interface {
	CollectionNameExists(ctx context.Context, name string) (int64, error)
	GetStaticCollectionView(ctx context.Context, id int64) (GetStaticCollectionViewRow, error)
	CreateCollection(ctx context.Context, input CreateCollectionParams) (Collection, error)
	AddSeriesToCollection(ctx context.Context, input AddSeriesToCollectionParams) (int64, error)
	TouchCollection(ctx context.Context, id int64) error
	GetSeriesNamesByIDs(ctx context.Context, ids []int64) ([]GetSeriesNamesByIDsRow, error)
}

// CollectionWrite adds the edits owned by manual collection use cases.
type CollectionWrite interface {
	AddSelectedSeries(ctx context.Context, id, libraryID int64, ids []int64) (eligible, added int, err error)
	CollectionCreateWrite
	UpdateCollectionDetails(ctx context.Context, input UpdateCollectionDetailsParams) error
	DeleteCollection(ctx context.Context, id int64) (int64, error)
	RemoveSeriesFromCollection(ctx context.Context, input RemoveSeriesFromCollectionParams) (int64, error)
}

// SmartSnapshotWrite reads current saved conditions without exposing manual edits.
type SmartSnapshotWrite interface {
	CollectionCreateWrite
	GetSmartFilterByID(ctx context.Context, id int64) (SmartFilter, error)
	SearchSmartCollectionSeries(ctx context.Context, filter SmartCollectionFilter, limit, offset int) ([]SearchSeriesPagedRow, int, error)
}

// WithCollectionWrite never exposes the underlying sqlc handle through its callback.
func (s *SqlStore) WithCollectionWrite(ctx context.Context, apply func(CollectionWrite) error) error {
	return s.ExecTx(ctx, func(q *Queries) error { return apply(collectionWrite{collectionCreateWrite{q: q}}) })
}

// WithSmartSnapshot reads the shelf and creates its manual snapshot under the same write lock.
func (s *SqlStore) WithSmartSnapshot(ctx context.Context, apply func(SmartSnapshotWrite) error) error {
	return s.ExecTx(ctx, func(q *Queries) error { return apply(smartSnapshotWrite{collectionCreateWrite{q: q}}) })
}

type collectionCreateWrite struct{ q *Queries }
type collectionWrite struct{ collectionCreateWrite }
type smartSnapshotWrite struct{ collectionCreateWrite }

func (tx collectionCreateWrite) CollectionNameExists(ctx context.Context, name string) (int64, error) {
	return tx.q.CollectionNameExists(ctx, name)
}
func (tx collectionCreateWrite) GetStaticCollectionView(ctx context.Context, id int64) (GetStaticCollectionViewRow, error) {
	return tx.q.GetStaticCollectionView(ctx, id)
}
func (tx collectionCreateWrite) CreateCollection(ctx context.Context, input CreateCollectionParams) (Collection, error) {
	return tx.q.CreateCollection(ctx, input)
}
func (tx collectionWrite) UpdateCollectionDetails(ctx context.Context, input UpdateCollectionDetailsParams) error {
	return tx.q.UpdateCollectionDetails(ctx, input)
}
func (tx collectionWrite) DeleteCollection(ctx context.Context, id int64) (int64, error) {
	return tx.q.DeleteCollection(ctx, id)
}
func (tx collectionCreateWrite) AddSeriesToCollection(ctx context.Context, input AddSeriesToCollectionParams) (int64, error) {
	return tx.q.AddSeriesToCollection(ctx, input)
}
func (tx collectionWrite) RemoveSeriesFromCollection(ctx context.Context, input RemoveSeriesFromCollectionParams) (int64, error) {
	return tx.q.RemoveSeriesFromCollection(ctx, input)
}
func (tx collectionCreateWrite) TouchCollection(ctx context.Context, id int64) error {
	return tx.q.TouchCollection(ctx, id)
}
func (tx collectionCreateWrite) GetSeriesNamesByIDs(ctx context.Context, ids []int64) ([]GetSeriesNamesByIDsRow, error) {
	return tx.q.GetSeriesNamesByIDs(ctx, ids)
}
func (tx smartSnapshotWrite) GetSmartFilterByID(ctx context.Context, id int64) (SmartFilter, error) {
	return tx.q.GetSmartFilterByID(ctx, id)
}
func (tx smartSnapshotWrite) SearchSmartCollectionSeries(ctx context.Context, filter SmartCollectionFilter, limit, offset int) ([]SearchSeriesPagedRow, int, error) {
	return tx.q.SearchSmartCollectionSeries(ctx, filter, limit, offset)
}

// AddSelectedSeries checks and inserts the same fixed IDs inside the collection transaction.
// json_each keeps the number of SQL parameters independent of the size of the selection.
func (tx collectionWrite) AddSelectedSeries(ctx context.Context, id, libraryID int64, ids []int64) (int, int, error) {
	data, err := json.Marshal(ids)
	if err != nil {
		return 0, 0, err
	}
	const scope = " FROM series WHERE id IN (SELECT value FROM json_each(?)) AND (? = 0 OR library_id = ?)"
	var eligible int
	if err := tx.q.db.QueryRowContext(ctx, "SELECT count(*)"+scope, string(data), libraryID, libraryID).Scan(&eligible); err != nil {
		return 0, 0, err
	}
	result, err := tx.q.db.ExecContext(ctx, "INSERT INTO collection_series(collection_id, series_id) SELECT ?, id"+scope+" ON CONFLICT(collection_id, series_id) DO NOTHING", id, string(data), libraryID, libraryID)
	if err != nil {
		return 0, 0, err
	}
	n, err := result.RowsAffected()
	return eligible, int(n), err
}
