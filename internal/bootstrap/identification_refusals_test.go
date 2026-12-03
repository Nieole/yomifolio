// These tests guard how the owner's identification routes refuse: each refusal carries a stable
// code and a message in the request's interface language, and an unexpected failure never shows
// the server's own error text.

package bootstrap_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// rawIn performs one request in the interface language locale.
func (w *identificationWeb) rawIn(locale, method, path, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if w.cookie != nil {
		r.AddCookie(w.cookie)
		r.Header.Set("X-CSRF-Token", w.csrf)
	}
	r.Header.Set("X-App-Locale", locale)
	r.Header.Set("Accept-Language", locale)
	rec := httptest.NewRecorder()
	w.router.ServeHTTP(rec, r)
	return rec
}

// refused sends the request in zh-CN and en-US, asserts both are refused with status and code and
// carry no-store, and returns the two messages.
func (w *identificationWeb) refused(method, path, body string, status int, code string) (zh, en string) {
	w.t.Helper()
	messages := map[string]string{}
	for _, locale := range []string{"zh-CN", "en-US"} {
		rec := w.rawIn(locale, method, path, body)
		var answer struct {
			Code  string `json:"code"`
			Error string `json:"error"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil || rec.Code != status || answer.Code != code {
			w.t.Fatalf("%s %s %s (%s): %d %s want %d %q", method, path, body, locale, rec.Code, rec.Body, status, code)
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-store" {
			w.t.Fatalf("%s %s: Cache-Control %q", method, path, got)
		}
		messages[locale] = answer.Error
	}
	return messages["zh-CN"], messages["en-US"]
}

func wantMessages(t *testing.T, gotZH, gotEN, wantZH, wantEN string) {
	t.Helper()
	if gotZH != wantZH || gotEN != wantEN {
		t.Fatalf("messages %q / %q want %q / %q", gotZH, gotEN, wantZH, wantEN)
	}
}

func TestIdentificationRefusalsReadInTheInterfaceLanguage(t *testing.T) {
	web, _, _, ids := pendingFixture(t, 1, rivalCandidates)
	series := seriesPath(ids[0], "")

	zh, en := web.refused("GET", "/api/identification/series/999999", "", http.StatusNotFound, "series_not_found")
	wantMessages(t, zh, en, "系列不存在。", "Series not found.")
	zh, en = web.refused("POST", seriesPath(ids[0], "not-found"), "", http.StatusConflict, "not_pending")
	wantMessages(t, zh, en, "这个系列已在别处处理，不再等这个决定。", "This series was handled elsewhere and no longer waits for this decision.")
	web.refused("GET", "/api/identification/pending?limit=51", "", http.StatusBadRequest, "invalid_query")
	web.refused("GET", "/api/identification/pending?category="+strings.Repeat("c", 65), "", http.StatusBadRequest, "invalid_query")
	zh, en = web.refused("POST", seriesPath(ids[0], "identify"), `{"candidate_ids":[]}`, http.StatusBadRequest, "invalid_awaiting")
	wantMessages(t, zh, en,
		"参数无效：一个决定引用 1 到 5 个已知来源的证据候选，每个来源至多一个。",
		"Invalid request: a decision cites 1-5 evidence candidates of known sources, at most one per source.")
	web.refused("POST", seriesPath(ids[0], "research"), `{"query":"!!! ---"}`, http.StatusBadRequest, "invalid_research")
	web.refused("PUT", series+"conclusions/llm", `{"result":{"Title":"Sierra","SourceID":7}}`, http.StatusBadRequest, "not_identifiable")
	web.refused("DELETE", series+"conclusions/bangumi", "", http.StatusNotFound, "no_conclusion")
	web.refused("POST", notePath(ids[0], 999999), "", http.StatusNotFound, "note_not_found")
	web.refused("POST", "/api/identification/prefetch", `{"library_id":999999}`, http.StatusNotFound, "library_not_found")
}

func TestIdentificationRoutesRefuseMalformedRequestsAlike(t *testing.T) {
	web, _, _, ids := pendingFixture(t, 1, rivalCandidates)

	for _, path := range []string{"/api/identification/series/0", "/api/identification/series/-2", "/api/identification/series/abc"} {
		zh, en := web.refused("GET", path, "", http.StatusBadRequest, "invalid_id")
		wantMessages(t, zh, en, "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number.")
	}
	web.refused("POST", notePath(ids[0], 0), "", http.StatusBadRequest, "invalid_id")
	web.refused("POST", "/api/identification/prefetch", `{"library_id":-1}`, http.StatusBadRequest, "invalid_id")
	web.refused("GET", "/api/identification/pending?offset=abc", "", http.StatusBadRequest, "invalid_query")
	for path, body := range map[string]string{
		seriesPath(ids[0], "identify"):            `{"candidate_ids":`,
		seriesPath(ids[0], "exclusions"):          ``,
		seriesPath(ids[0], "research"):            `not json`,
		seriesPath(ids[0], "conclusions/bangumi"): `{}`,
		"/api/identification/prefetch":            `[`,
	} {
		method := "POST"
		if strings.Contains(path, "conclusions") {
			method = "PUT"
		}
		zh, en := web.refused(method, path, body, http.StatusBadRequest, "invalid_body")
		wantMessages(t, zh, en, "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed.")
	}
}

func TestIdentificationLaunchesAnswerAccepted(t *testing.T) {
	web, _, _, ids := pendingFixture(t, 1, rivalCandidates)

	if rec := web.raw("POST", "/api/identification/prefetch", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("prefetch of every library: %d %s", rec.Code, rec.Body)
	}
	if rec := web.raw("POST", seriesPath(ids[0], "research"), `{"query":"Sierra"}`); rec.Code != http.StatusAccepted {
		t.Fatalf("research: %d %s", rec.Code, rec.Body)
	}
}
