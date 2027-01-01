package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

func (s *SqlStore) HomeModules(ctx context.Context, userID int64) ([]string, error) {
	var raw string
	err := s.db.QueryRowContext(ctx, "SELECT modules FROM user_home_layout WHERE user_id=?", userID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var modules []string
	err = json.Unmarshal([]byte(raw), &modules)
	return modules, err
}

func (s *SqlStore) SaveHomeModules(ctx context.Context, userID int64, modules []string) error {
	if modules == nil {
		_, err := s.db.ExecContext(ctx, "DELETE FROM user_home_layout WHERE user_id=?", userID)
		return err
	}
	raw, err := json.Marshal(modules)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO user_home_layout(user_id,modules) VALUES(?,?)
 ON CONFLICT(user_id) DO UPDATE SET modules=excluded.modules`, userID, string(raw))
	return err
}
