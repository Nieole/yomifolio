// 本文件是「个人系列短评」（第 6 项）的 HTTP 层：当前用户对某系列的评分（1-5）+ 短文本的读写。
// 与全局 series.rating（刮削元数据）区分——这是每用户的私人评价。未登录（首启/单用户）时读为空、写为无操作。

package api

import (
	"net/http"
	"time"
)

// SeriesReviewView is this reader's own rating and review of a series; exists is false, rating
// null and review empty while they have written none.
type SeriesReviewView struct {
	Exists    bool       `json:"exists"`
	Rating    *float64   `json:"rating"`
	Review    string     `json:"review"`
	UpdatedAt *time.Time `json:"updated_at"`
}

// SeriesReviewInput is the rating and review a reader saves; both empty deletes the review.
type SeriesReviewInput struct {
	Rating *float64 `json:"rating"`
	Review string   `json:"review"`
}

func (c *ReaderHTTP) getSeriesReview(r *http.Request) (SeriesReviewView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesReviewView{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesReviewView{}, err
	}
	out, err := c.reviews.Get(r.Context(), subject, seriesID)
	return SeriesReviewView(out), err
}

func (c *ReaderHTTP) putSeriesReview(r *http.Request, in SeriesReviewInput) (SeriesReviewView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesReviewView{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesReviewView{}, err
	}
	out, err := c.reviews.Save(r.Context(), subject, seriesID, in.Rating, in.Review)
	return SeriesReviewView(out), err
}

// deleteSeriesReview deletes this reader's review and answers it gone.
func (c *ReaderHTTP) deleteSeriesReview(r *http.Request) (SeriesReviewView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesReviewView{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesReviewView{}, err
	}
	return SeriesReviewView{}, c.reviews.Delete(r.Context(), subject, seriesID)
}
