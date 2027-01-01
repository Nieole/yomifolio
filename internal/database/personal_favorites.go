package database

import "context"

func (s *SqlStore) SetPersonalFavorite(ctx context.Context, userID, seriesID int64, on bool) error {
	query := "DELETE FROM user_series_favorites WHERE user_id=? AND series_id=?"
	if on {
		query = "INSERT INTO user_series_favorites(user_id,series_id) VALUES(?,?) ON CONFLICT DO NOTHING"
	}
	_, err := s.db.ExecContext(ctx, query, userID, seriesID)
	return err
}

const personalFavoriteColumn = "EXISTS(SELECT 1 FROM user_series_favorites f WHERE f.user_id=? AND f.series_id=s.id) AS personal_favorite"

func (s *SqlStore) PersonalFavorite(ctx context.Context, userID, seriesID int64) (bool, error) {
	var on bool
	err := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM user_series_favorites WHERE user_id=? AND series_id=?)", userID, seriesID).Scan(&on)
	return on, err
}
