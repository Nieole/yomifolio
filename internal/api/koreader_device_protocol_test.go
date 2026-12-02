// The KOReader device endpoints speak kosync, not the browser contract: their statuses, content
// types and bodies stay what KOReader expects while the settings page's routes answer views and
// refusals.

package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
	"yomifolio/internal/koreader"
)

// kosyncAnswer is what one device request was answered.
type kosyncAnswer struct {
	status      int
	contentType string
	body        map[string]any
	raw         string
}

// kosyncDevice sends requests as a KOReader device does, with its account headers.
type kosyncDevice struct {
	t          *testing.T
	base       string
	user, key  string
	acceptJSON string
}

func (d kosyncDevice) send(method, path, body string) kosyncAnswer {
	d.t.Helper()
	var reader *strings.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	var req *http.Request
	var err error
	if reader != nil {
		req, err = http.NewRequest(method, d.base+path, reader)
	} else {
		req, err = http.NewRequest(method, d.base+path, nil)
	}
	if err != nil {
		d.t.Fatal(err)
	}
	if d.user != "" {
		req.Header.Set("x-auth-user", d.user)
		req.Header.Set("x-auth-key", d.key)
	}
	if d.acceptJSON != "" {
		req.Header.Set("Accept", d.acceptJSON)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		d.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	var raw bytes.Buffer
	_, _ = raw.ReadFrom(resp.Body)
	answer := kosyncAnswer{status: resp.StatusCode, contentType: resp.Header.Get("Content-Type"), raw: raw.String()}
	_ = json.Unmarshal(raw.Bytes(), &answer.body)
	return answer
}

func (d kosyncDevice) want(method, path, body string, status int, contentType string, want map[string]any) kosyncAnswer {
	d.t.Helper()
	got := d.send(method, path, body)
	if got.status != status || got.contentType != contentType {
		d.t.Fatalf("%s %s: %d %q %s, want %d %q", method, path, got.status, got.contentType, got.raw, status, contentType)
	}
	if want != nil && !reflect.DeepEqual(got.body, want) {
		d.t.Fatalf("%s %s answered %v, want %v", method, path, got.body, want)
	}
	return got
}

func TestKOReaderDeviceEndpointsKeepTheKosyncProtocol(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	router := chi.NewRouter()
	c.SetupRoutes(router)
	c.SetupKOReaderRoutes(router)
	srv := httptest.NewServer(router)
	t.Cleanup(srv.Close)
	admin := (&routeServer{t: t, srv: srv}).signIn("admin")

	saveKOReaderSettings(t, admin, `{"enabled":true,"base_path":"/koreader","allow_registration":true,"match_mode":"binary_hash","path_ignore_extension":false}`)
	var account KOReaderAccountResponse
	admin.call(http.MethodPost, "/api/system/koreader/accounts", map[string]string{"username": "reader"}, http.StatusCreated, &account)

	const vendor = "application/vnd.koreader.v1+json"
	anonymous := kosyncDevice{t: t, base: srv.URL}
	device := kosyncDevice{t: t, base: srv.URL, user: account.Username, key: koreader.HashKey(account.SyncKey)}
	stranger := kosyncDevice{t: t, base: srv.URL, user: account.Username, key: koreader.HashKey("not-the-key")}

	anonymous.want(http.MethodGet, "/koreader/healthcheck", "", http.StatusOK, "application/json", map[string]any{"state": "OK"})
	if robots := anonymous.want(http.MethodGet, "/koreader/robots.txt", "", http.StatusOK, "text/plain; charset=utf-8", nil); robots.raw != "User-agent: *\nDisallow: /\n" {
		t.Fatalf("robots.txt reads %q", robots.raw)
	}
	anonymous.want(http.MethodPost, "/koreader/users/create", "{", http.StatusBadRequest, "application/json", map[string]any{"code": float64(400), "message": "Invalid request"})
	anonymous.want(http.MethodPost, "/koreader/users/create", `{"username":"reader","password":"0123456789abcdef0123456789abcdef"}`, http.StatusPaymentRequired, "application/json", map[string]any{"code": float64(402), "message": "Username is already registered."})
	anonymous.want(http.MethodPost, "/koreader/users/create", `{"username":"newcomer","password":"0123456789abcdef0123456789abcdef"}`, http.StatusCreated, "application/json", map[string]any{"username": "newcomer"})

	stranger.want(http.MethodGet, "/koreader/users/auth", "", http.StatusUnauthorized, "application/json", map[string]any{"message": "Unauthorized"})
	device.want(http.MethodGet, "/koreader/users/auth", "", http.StatusOK, "application/json", map[string]any{"state": "OK", "authorized": "OK"})
	vendorDevice := device
	vendorDevice.acceptJSON = vendor
	vendorDevice.want(http.MethodGet, "/koreader/users/auth", "", http.StatusOK, vendor, map[string]any{"state": "OK", "authorized": "OK"})

	device.want(http.MethodGet, "/koreader/syncs/progress/unknown-document", "", http.StatusNotFound, "application/json", map[string]any{"message": "Not found"})
	pushed := device.want(http.MethodPut, "/koreader/syncs/progress", `{"document":"device-document","progress":"p-3","percentage":0.3,"device":"Boox","device_id":"DEVICE-1"}`, http.StatusOK, "application/json", nil)
	if len(pushed.body) != 3 || pushed.body["state"] != "OK" || pushed.body["document"] != "device-document" || pushed.body["timestamp"] == nil {
		t.Fatalf("progress push answered %v", pushed.body)
	}
	pulled := device.want(http.MethodGet, "/koreader/syncs/progress/device-document", "", http.StatusOK, "application/json", nil)
	for _, key := range []string{"state", "username", "document", "progress", "percentage", "device", "device_id", "timestamp"} {
		if _, ok := pulled.body[key]; !ok {
			t.Fatalf("progress pull lacks %q: %v", key, pulled.body)
		}
	}
	if len(pulled.body) != 8 || pulled.body["progress"] != "p-3" || pulled.body["device_id"] != "DEVICE-1" {
		t.Fatalf("progress pull answered %v", pulled.body)
	}

	saveKOReaderSettings(t, admin, `{"enabled":false,"base_path":"/koreader","allow_registration":true,"match_mode":"binary_hash","path_ignore_extension":false}`)
	device.want(http.MethodGet, "/koreader/users/auth", "", http.StatusServiceUnavailable, "application/json", map[string]any{"error": "KOReader sync is disabled"})
	anonymous.want(http.MethodPost, "/koreader/users/create", `{"username":"late","password":"x"}`, http.StatusServiceUnavailable, "application/json", map[string]any{"error": "KOReader sync is disabled"})
}

// saveKOReaderSettings saves the settings page's KOReader form over the version it reads first.
func saveKOReaderSettings(t *testing.T, admin *routeSession, form string) {
	t.Helper()
	resp, body := admin.do(http.MethodGet, "/api/system/koreader", "", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("ETag") == "" {
		t.Fatalf("read KOReader settings: %d %q %s", resp.StatusCode, resp.Header.Get("ETag"), body)
	}
	admin.with("If-Match", resp.Header.Get("ETag")).call(http.MethodPost, "/api/system/koreader", form, http.StatusOK, nil)
}
