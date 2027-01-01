package api

import (
	"context"
	"net/http"

	"yomifolio/internal/application"
)

type PersonalFavorites interface {
	PersonalFavorite(context.Context, int64, int64) (bool, error)
	SetPersonalFavorite(context.Context, int64, int64, bool) error
}

type PersonalFavoriteRequest struct {
	Favorite *bool `json:"favorite"`
}

func (c *ReaderHTTP) setPersonalFavorite(r *http.Request, in PersonalFavoriteRequest) (PersonalFavoriteRequest, error) {
	userID := c.currentUserID(r)
	if userID == 0 || in.Favorite == nil {
		return PersonalFavoriteRequest{}, errInvalidBody
	}
	id, err := parseID(r, "seriesId")
	if err != nil {
		return PersonalFavoriteRequest{}, err
	}
	if _, err = c.seriesOf(r.Context(), id); err != nil {
		return PersonalFavoriteRequest{}, err
	}
	if err = c.favorites.SetPersonalFavorite(r.Context(), userID, id, *in.Favorite); err != nil {
		return PersonalFavoriteRequest{}, err
	}
	// The refresh stream is shared. Keep the reader and target private.
	c.publish(application.Refresh{Areas: catalogueChanged})
	return in, nil
}
