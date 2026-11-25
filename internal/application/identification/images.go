package identification

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/images"
	"yomifolio/internal/metadata"
)

// Image kinds of an identification images result.
const (
	ImageLocalCover     = "local_cover"
	ImagePage           = "page"
	ImageCandidateCover = "candidate_cover"
)

// maxCandidateCovers bounds the candidate covers one request may ask for.
const maxCandidateCovers = 3

// coverFetchTimeout bounds one candidate cover fetch, redirects included.
const coverFetchTimeout = 15 * time.Second

// ErrImageBudget reports a result that would exceed delegated.MaxImageResultBytes; nothing is cut.
var ErrImageBudget = errors.New("identification images exceed result budget")

// coverSlots bounds concurrently held candidate cover bodies and decodes.
var coverSlots = make(chan struct{}, 2)

// CandidateRef names one candidate of the series' evidence packet; the cover URL is the packet's.
type CandidateRef struct {
	Source  string `json:"source"`
	EntryID string `json:"entry_id"`
}

// ImagesInput selects identification images of one series: its local cover always, 1..3 pages of
// one of its books when Pages is set, and the covers of up to three packet candidates.
type ImagesInput struct {
	SeriesID   int64          `json:"series_id"`
	BookID     int64          `json:"book_id,omitempty"`
	Pages      []int64        `json:"pages,omitempty"`
	Candidates []CandidateRef `json:"candidates,omitempty"`
}

// IdentificationImage describes one JPEG thumbnail; Data travels as an image block, not as text.
type IdentificationImage struct {
	Kind    string `json:"kind"`
	BookID  int64  `json:"book_id,omitempty"`
	Page    int64  `json:"page,omitempty"`
	Source  string `json:"source,omitempty"`
	EntryID string `json:"entry_id,omitempty"`
	Width   int    `json:"width"`
	Height  int    `json:"height"`
	Data    []byte `json:"-"`
}

// UnavailableImage is a requested image that could not be served, with the reason.
type UnavailableImage struct {
	Kind    string `json:"kind"`
	Source  string `json:"source,omitempty"`
	EntryID string `json:"entry_id,omitempty"`
	Reason  string `json:"reason"`
}

// IdentificationImages is the ordered image set of one series.
type IdentificationImages struct {
	SeriesID    int64                 `json:"series_id"`
	Images      []IdentificationImage `json:"images"`
	Unavailable []UnavailableImage    `json:"unavailable"`
}

// WithCoverTransport replaces the network under candidate cover fetches; nil keeps the default.
func (s *Service) WithCoverTransport(transport http.RoundTripper) *Service {
	s.coverTransport = transport
	return s
}

// Images reads the identification images of one authorized series. Local images keep the
// delegated content-access checks; candidate covers are fetched only from the URL stored in the
// series' evidence packet, and only from that candidate source's own cover hosts.
func (s *Service) Images(ctx context.Context, subject delegated.Subject, in ImagesInput) (IdentificationImages, error) {
	out := IdentificationImages{SeriesID: in.SeriesID, Images: []IdentificationImage{}, Unavailable: []UnavailableImage{}}
	if len(in.Candidates) > maxCandidateCovers || (len(in.Pages) > 0) != (in.BookID != 0) {
		return out, delegated.ErrInvalid
	}
	if _, err := s.delegated.GetSeries(ctx, subject, in.SeriesID); err != nil {
		return out, err
	}
	cover, err := s.delegated.SeriesCover(ctx, subject, in.SeriesID)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		out.Unavailable = append(out.Unavailable, UnavailableImage{Kind: ImageLocalCover, Reason: "series has no local cover"})
	case err != nil:
		return out, err
	default:
		for _, t := range cover.Images {
			out.Images = append(out.Images, IdentificationImage{Kind: ImageLocalCover, BookID: cover.BookID, Width: t.Width, Height: t.Height, Data: t.Data})
		}
	}
	if len(in.Pages) > 0 {
		pages, err := s.delegated.PageThumbnails(ctx, subject, delegated.PageThumbnailsInput{SeriesID: in.SeriesID, BookID: in.BookID, Pages: in.Pages})
		if err != nil {
			return out, err
		}
		for _, t := range pages.Images {
			out.Images = append(out.Images, IdentificationImage{Kind: ImagePage, BookID: pages.BookID, Page: t.Page, Width: t.Width, Height: t.Height, Data: t.Data})
		}
	}
	if len(in.Candidates) > 0 {
		packet, err := s.Evidence(ctx, in.SeriesID)
		if err != nil && !errors.Is(err, ErrNotFound) {
			return out, err
		}
		for _, ref := range in.Candidates {
			img, reason := s.candidateCover(ctx, packet, ref)
			if reason != "" {
				out.Unavailable = append(out.Unavailable, UnavailableImage{Kind: ImageCandidateCover, Source: ref.Source, EntryID: ref.EntryID, Reason: reason})
				continue
			}
			out.Images = append(out.Images, img)
		}
	}
	if !withinImageBudget(out) {
		return IdentificationImages{}, ErrImageBudget
	}
	return out, nil
}

// withinImageBudget measures the complete result surrogate: base64 image blocks, the structured
// result, its JSON text copy, and a fixed 4 KiB reserve for protocol framing.
func withinImageBudget(out IdentificationImages) bool {
	structured, err := json.Marshal(out)
	if err != nil {
		return false
	}
	size := 2*len(structured) + 4096
	for _, img := range out.Images {
		size += base64.StdEncoding.EncodedLen(len(img.Data)) + 64
	}
	return size <= delegated.MaxImageResultBytes
}

func (s *Service) candidateCover(ctx context.Context, packet EvidencePacket, ref CandidateRef) (IdentificationImage, string) {
	coverURL, found := "", false
	for _, src := range packet.Sources {
		if src.Source != ref.Source {
			continue
		}
		for _, c := range src.Candidates {
			if c.EntryID == ref.EntryID {
				coverURL, found = c.CoverURL, true
			}
		}
	}
	switch {
	case !found:
		return IdentificationImage{}, "candidate is not in the series' evidence packet"
	case coverURL == "":
		return IdentificationImage{}, "candidate has no cover"
	case !metadata.IsSourceCoverURL(ref.Source, coverURL):
		return IdentificationImage{}, "cover host is not a known cover host of the source"
	}
	select {
	case coverSlots <- struct{}{}:
		defer func() { <-coverSlots }()
	case <-ctx.Done():
		return IdentificationImage{}, "cover fetch failed"
	}
	data, reason := s.fetchCover(ctx, ref.Source, coverURL)
	if reason != "" {
		return IdentificationImage{}, reason
	}
	thumb, err := images.EvidenceThumbnail(ctx, data)
	if errors.Is(err, images.ErrEvidenceLimit) {
		return IdentificationImage{}, "cover is too large"
	}
	if err != nil {
		return IdentificationImage{}, "cover is not an image"
	}
	return IdentificationImage{Kind: ImageCandidateCover, Source: ref.Source, EntryID: ref.EntryID, Width: thumb.Width, Height: thumb.Height, Data: thumb.Data}, ""
}

var errForeignRedirect = errors.New("redirect outside source cover hosts")

// fetchCover downloads one cover, following redirects only within the source's cover hosts.
func (s *Service) fetchCover(ctx context.Context, source, coverURL string) ([]byte, string) {
	client := &http.Client{Transport: s.coverTransport, Timeout: coverFetchTimeout, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) >= 3 || !metadata.IsSourceCoverURL(source, r.URL.String()) {
			return errForeignRedirect
		}
		return nil
	}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, coverURL, nil)
	if err != nil {
		return nil, "cover fetch failed"
	}
	resp, err := client.Do(req)
	if errors.Is(err, errForeignRedirect) {
		return nil, "cover redirect leaves the source's cover hosts"
	}
	if err != nil {
		return nil, "cover fetch failed"
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Sprintf("cover fetch failed (HTTP %d)", resp.StatusCode)
	}
	if !strings.HasPrefix(strings.ToLower(resp.Header.Get("Content-Type")), "image/") {
		return nil, "cover is not an image"
	}
	if resp.ContentLength > images.EvidenceSourceBytes {
		return nil, "cover is too large"
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, images.EvidenceSourceBytes+1))
	if err != nil {
		return nil, "cover fetch failed"
	}
	if len(data) > images.EvidenceSourceBytes {
		return nil, "cover is too large"
	}
	return data, ""
}
