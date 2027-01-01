package api

import (
	"cmp"
	"context"
	"net/http"
	"slices"

	"yomifolio/internal/database"
)

type LibraryPreferences interface {
	LibraryRanks(context.Context, int64) (map[int64]database.LibraryRank, error)
	SaveLibraryOrder(context.Context, int64, []int64, int) error
	HomeModules(context.Context, int64) ([]string, error)
	SaveHomeModules(context.Context, int64, []string) error
}

type LibraryOrder struct {
	Order       []int64 `json:"order"`
	PinnedCount int     `json:"pinned_count"`
}

func (c *libraryHTTP) orderLibraries(r *http.Request, libs []database.Library) (map[int64]database.LibraryRank, error) {
	user, ok := userFromContext(r.Context())
	if !ok {
		return nil, nil
	}
	ranks, err := c.preferences.LibraryRanks(r.Context(), user.ID)
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(libs, func(a, b database.Library) int {
		left, l := ranks[a.ID]
		right, r := ranks[b.ID]
		if l != r {
			if l {
				return -1
			}
			return 1
		}
		return cmp.Compare(left.Position, right.Position)
	})
	return ranks, nil
}

func (c *libraryHTTP) saveLibraryOrder(r *http.Request, in LibraryOrder) (LibraryOrder, error) {
	user, ok := userFromContext(r.Context())
	if !ok || in.PinnedCount < 0 || in.PinnedCount > len(in.Order) {
		return LibraryOrder{}, errInvalidBody
	}
	libs, err := c.store.ListLibraries(r.Context())
	if err != nil {
		return LibraryOrder{}, err
	}
	visible := map[int64]bool{}
	for _, lib := range libs {
		visible[lib.ID] = true
	}
	for _, id := range in.Order {
		if !visible[id] {
			return LibraryOrder{}, database.ErrLibraryNotFound
		}
		delete(visible, id)
	}
	if len(visible) > 0 {
		return LibraryOrder{}, errInvalidBody
	}
	return in, c.preferences.SaveLibraryOrder(r.Context(), user.ID, in.Order, in.PinnedCount)
}
