package bootstrap_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/api"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/parser"
)

// coverNetwork stands in for the internet behind the source cover hosts and records every URL asked for.
type coverNetwork struct {
	mu    sync.Mutex
	hits  []string
	png   []byte
	noisy []byte
}

func (n *coverNetwork) RoundTrip(r *http.Request) (*http.Response, error) {
	n.mu.Lock()
	n.hits = append(n.hits, r.URL.String())
	n.mu.Unlock()
	reply := func(status int, contentType string, body []byte, header ...string) (*http.Response, error) {
		h := http.Header{"Content-Type": {contentType}}
		for i := 0; i+1 < len(header); i += 2 {
			h.Set(header[i], header[i+1])
		}
		return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(bytes.NewReader(body)), ContentLength: int64(len(body)), Request: r}, nil
	}
	switch r.URL.Host + r.URL.Path {
	case "lain.bgm.tv/ok.png", "evil.example/x.png":
		return reply(200, "image/png", n.png)
	case "uploads.mangadex.org/noisy.png":
		return reply(200, "image/png", n.noisy)
	case "lain.bgm.tv/hop.png":
		return reply(302, "text/plain", nil, "Location", "https://evil.example/x.png")
	case "s4.anilist.co/big.png":
		return reply(200, "image/png", make([]byte, 16<<20|1))
	case "s4.anilist.co/page.html":
		return reply(200, "text/html", []byte("<html>not a cover</html>"))
	case "s4.anilist.co/broken.png":
		return reply(500, "text/plain", []byte("down"))
	}
	return reply(404, "text/plain", nil)
}

func (n *coverNetwork) requested() []string {
	n.mu.Lock()
	defer n.mu.Unlock()
	return slices.Clone(n.hits)
}

func solidPNG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := 0; i < len(img.Pix); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = c.R, c.G, c.B, c.A
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

// An agent reads a series' local cover, chosen page thumbnails and its evidence candidates' covers
// in one call. Candidate covers come only from the stored packet's URL on the candidate source's
// own cover host; foreign hosts, foreign redirects, oversize files, non-images and failed fetches
// are reported per candidate, and an over-budget request is refused whole rather than truncated.
func TestMCPIdentificationImages(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: "Foo Bar", Path: filepath.Join(root, "Foo Bar")})
	if err != nil {
		t.Fatal(err)
	}
	red := solidPNG(t, 800, 400, color.RGBA{R: 230, G: 20, B: 40, A: 255})
	noise := image.NewRGBA(image.Rect(0, 0, 384, 384))
	rng := rand.New(rand.NewSource(5))
	for i := 0; i < len(noise.Pix); i += 4 {
		noise.Pix[i], noise.Pix[i+1], noise.Pix[i+2], noise.Pix[i+3] = byte(rng.Intn(256)), byte(rng.Intn(256)), byte(rng.Intn(256)), 255
	}
	var noisy bytes.Buffer
	if err = png.Encode(&noisy, noise); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "Foo Bar", "v01.cbz")
	if err = os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	z := zip.NewWriter(&archive)
	for i, data := range [][]byte{red, noisy.Bytes(), noisy.Bytes(), noisy.Bytes()} {
		w, e := z.Create(fmt.Sprintf("%03d.png", i+1))
		if e != nil {
			t.Fatal(e)
		}
		_, _ = w.Write(data)
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, archive.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	thumbnails := config.ThumbnailDir(cfg.Snapshot())
	if err = os.MkdirAll(thumbnails, 0o700); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(thumbnails, "cover.png"), red, 0o600); err != nil {
		t.Fatal(err)
	}
	book, err := store.CreateBook(ctx, database.CreateBookParams{LibraryID: lib.ID, SeriesID: series.ID, Name: "v01.cbz", Path: path, Size: int64(archive.Len()), PageCount: 4, FileModifiedAt: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.DB().ExecContext(ctx, `UPDATE books SET cover_path='cover.png' WHERE id=?`, book.ID); err != nil {
		t.Fatal(err)
	}

	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, _ string) ([]*metadata.SeriesMetadata, int, error) {
		switch source {
		case "bangumi":
			return []*metadata.SeriesMetadata{
				{Title: "Foo Bar", SourceID: 1, CoverURL: "https://lain.bgm.tv/ok.png"},
				{Title: "Foo Bar 2", SourceID: 2, CoverURL: "https://evil.example/x.png"},
				{Title: "Foo Bar 3", SourceID: 3, CoverURL: "https://lain.bgm.tv/hop.png"},
			}, 3, nil
		case "anilist":
			return []*metadata.SeriesMetadata{
				{Title: "Foo Bar", SourceID: 4, CoverURL: "https://s4.anilist.co/big.png"},
				{Title: "Foo Bar", SourceID: 5, CoverURL: "https://s4.anilist.co/page.html"},
				{Title: "Foo Bar", SourceID: 6, CoverURL: "https://s4.anilist.co/broken.png"},
			}, 3, nil
		case "mangadex":
			return []*metadata.SeriesMetadata{
				{Title: "Foo Bar", SourceID: 7, CoverURL: "https://uploads.mangadex.org/noisy.png"},
				{Title: "Foo Bar", SourceID: 8, CoverURL: "https://uploads.mangadex.org/noisy.png"},
			}, 2, nil
		}
		return nil, 0, nil
	}}
	network := &coverNetwork{png: red, noisy: noisy.Bytes()}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true, CoverTransport: network}})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	request := sourceHTTP(t, process)
	request("POST", fmt.Sprintf("/libraries/%d/scrape", lib.ID), `{"provider":"bangumi"}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)

	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "images", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.Read}})
	if err != nil {
		t.Fatal(err)
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "images", Version: "1"}, nil)
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()

	type view struct {
		Images []struct {
			Kind          string `json:"kind"`
			Page          int64  `json:"page"`
			Source        string `json:"source"`
			EntryID       string `json:"entry_id"`
			Width, Height int
		} `json:"images"`
		Unavailable []struct {
			Kind    string `json:"kind"`
			Source  string `json:"source"`
			EntryID string `json:"entry_id"`
			Reason  string `json:"reason"`
		} `json:"unavailable"`
	}
	call := func(args map[string]any, wantError bool) (*mcp.CallToolResult, view) {
		t.Helper()
		out, e := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_get_identification_images", Arguments: args})
		if e != nil {
			if wantError {
				return nil, view{}
			}
			t.Fatalf("call %v: %v", args, e)
		}
		if out.IsError != wantError {
			t.Fatalf("call %v: %+v", args, out.Content)
		}
		raw, _ := json.Marshal(out)
		if len(raw) > 256<<10 {
			t.Fatalf("unbounded image result: %d", len(raw))
		}
		var v view
		if !wantError {
			assertTextCopy(t, "library_get_identification_images", out)
			structured, _ := json.Marshal(out.StructuredContent)
			if e = json.Unmarshal(structured, &v); e != nil {
				t.Fatal(e)
			}
			n := 0
			for _, c := range out.Content {
				if img, ok := c.(*mcp.ImageContent); ok {
					n++
					decoded, format, de := image.Decode(bytes.NewReader(img.Data))
					if de != nil || format != "jpeg" || img.MIMEType != "image/jpeg" || decoded.Bounds().Dx() > 384 || decoded.Bounds().Dy() > 384 || len(img.Data) > 96<<10 {
						t.Fatalf("image %d: %v %s %s", n, de, format, img.MIMEType)
					}
				}
			}
			if n != len(v.Images) {
				t.Fatalf("image blocks %d, structured images %d", n, len(v.Images))
			}
		}
		return out, v
	}

	candidates := func(pairs ...string) []map[string]string {
		var out []map[string]string
		for i := 0; i+1 < len(pairs); i += 2 {
			out = append(out, map[string]string{"source": pairs[i], "entry_id": pairs[i+1]})
		}
		return out
	}
	_, got := call(map[string]any{"series_id": series.ID, "book_id": book.ID, "pages": []int{1}, "candidates": candidates("bangumi", "1", "bangumi", "2", "bangumi", "3")}, false)
	kinds := []string{}
	for _, img := range got.Images {
		kinds = append(kinds, img.Kind+":"+img.Source+img.EntryID+fmt.Sprint(img.Page))
	}
	if !slices.Equal(kinds, []string{"local_cover:0", "page:1", "candidate_cover:bangumi10"}) {
		t.Fatalf("images %q", kinds)
	}
	reasons := map[string]string{}
	for _, u := range got.Unavailable {
		reasons[u.Source+u.EntryID] = u.Reason
	}
	if !strings.Contains(reasons["bangumi2"], "host") || !strings.Contains(reasons["bangumi3"], "redirect") || len(reasons) != 2 {
		t.Fatalf("bangumi refusals %+v", got.Unavailable)
	}
	_, got = call(map[string]any{"series_id": series.ID, "candidates": candidates("anilist", "4", "anilist", "5", "anilist", "6")}, false)
	reasons = map[string]string{}
	for _, u := range got.Unavailable {
		reasons[u.Source+u.EntryID] = u.Reason
	}
	if len(got.Images) != 1 || !strings.Contains(reasons["anilist4"], "large") || !strings.Contains(reasons["anilist5"], "not an image") || !strings.Contains(reasons["anilist6"], "fetch failed") {
		t.Fatalf("anilist %+v %+v", got.Images, got.Unavailable)
	}
	// A candidate outside the packet is refused without any fetch.
	before := len(network.requested())
	_, got = call(map[string]any{"series_id": series.ID, "candidates": candidates("bangumi", "999")}, false)
	if len(got.Unavailable) != 1 || !strings.Contains(got.Unavailable[0].Reason, "evidence packet") || len(network.requested()) != before {
		t.Fatalf("unknown candidate %+v", got.Unavailable)
	}
	// The caller cannot supply a URL.
	call(map[string]any{"series_id": series.ID, "candidates": []map[string]string{{"source": "bangumi", "entry_id": "1", "cover_url": "https://evil.example/x.png"}}}, true)
	call(map[string]any{"series_id": series.ID, "url": "https://evil.example/x.png"}, true)
	for _, hit := range network.requested() {
		if strings.HasPrefix(hit, "https://evil.example/") {
			t.Fatalf("fetched a foreign host: %v", network.requested())
		}
	}
	// Over budget is refused whole with an actionable message, never cut into a broken image.
	out, _ := call(map[string]any{"series_id": series.ID, "book_id": book.ID, "pages": []int{2, 3}, "candidates": candidates("mangadex", "7", "mangadex", "8")}, true)
	if out != nil {
		raw, _ := json.Marshal(out)
		if !strings.Contains(string(raw), "request fewer pages or candidates") {
			t.Fatalf("missing budget message: %s", raw)
		}
	}
	// Invalid page selections and unknown series fail; local reads release their archive borrow.
	for _, pages := range [][]int{{0}, {1, 2, 3, 4}, {1, 1}} {
		call(map[string]any{"series_id": series.ID, "book_id": book.ID, "pages": pages}, true)
	}
	call(map[string]any{"series_id": 999999}, true)
	if parser.ActiveArchiveBorrows(path) != 0 {
		t.Fatal("image request retained archive borrow")
	}
}
