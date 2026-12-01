// Mihon、OPDS 与二进制路由各有自己的协议：浏览器 JSON 路由对 ≤0 或非数字 ID 回 invalid_id 拒绝，
// 这些路由的答复（状态码与正文）一字不变。

package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

func TestProtocolAndBinaryRoutesAnswerMalformedIDsAsBefore(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	cfg := c.currentConfig()
	cfg.Protocols.OPDS.Enabled = true
	cfg.Protocols.Mihon.Enabled = true
	c.config.Replace(&cfg)
	seedBookFixture(t, store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 2)
	mkTestUser(t, store, "reader", database.RoleRegular)
	router := chi.NewRouter()
	c.SetupRoutes(router)
	c.SetupOPDSRoutes(router)
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	browser := newRouteServer(t, c).signIn("reader")

	cases := []struct {
		path       string
		basic      bool
		wantStatus int
		// wantBody is how the answer starts; only the Mihon progress answer goes on, with its server time.
		wantBody string
	}{
		{"/api/mihon/v1/series/0", true, 404, `{"error":"Series not found"}`},
		{"/api/mihon/v1/series/abc", true, 400, `{"error":"Invalid series ID"}`},
		{"/api/mihon/v1/series/-1/books", true, 200, `[]`},
		{"/api/mihon/v1/books/0/pages", true, 404, `{"error":"Book entity not found"}`},
		{"/api/mihon/v1/books/0/progress", true, 404, `{"code":"not_found","error":"Book not found","server_time":`},
		{"/api/mihon/v1/reading-lists/0/series", true, 404, `{"error":"Reading list not found"}`},
		{"/api/mihon/v1/collections/0/series", true, 404, `{"error":"Collection not found"}`},
		{"/api/mihon/v1/smart-collections/0/series", true, 404, `{"error":"Smart collection not found"}`},
		{"/opds/v1.2/books/0/pages/0", true, 404, `{"error":"Book entity not found"}`},
		{"/opds/v1.2/books/abc/pages/0", true, 400, `{"error":"Invalid book ID"}`},
		{"/api/pages/0/1", false, 404, `{"error":"Book entity not found"}`},
		{"/api/covers/0", false, 404, `{"error":"Book entity not found"}`},
		{"/api/books/0/file", false, 404, `{"error":"Book entity not found"}`},
		{"/api/books/abc/file", false, 400, `{"error":"Invalid book ID"}`},
	}
	for _, tc := range cases {
		var status int
		var body string
		if tc.basic {
			req, _ := http.NewRequest(http.MethodGet, server.URL+tc.path, nil)
			req.SetBasicAuth("reader", "password1")
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			data, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			status, body = resp.StatusCode, string(data)
		} else {
			resp, data := browser.do(http.MethodGet, tc.path, "", nil)
			status, body = resp.StatusCode, string(data)
		}
		if status != tc.wantStatus || !strings.HasPrefix(strings.TrimSpace(body), tc.wantBody) {
			t.Errorf("GET %s: %d %q want %d %q", tc.path, status, strings.TrimSpace(body), tc.wantStatus, tc.wantBody)
		}
	}
}
