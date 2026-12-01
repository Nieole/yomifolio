package api

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// routeServer serves the fixture's full route table (Host.SetupRoutes) plus any extra mounts, so
// requests pass authGate and the typed route adapter exactly as the browser's do.
type routeServer struct {
	t   *testing.T
	srv *httptest.Server
}

func newRouteServer(t *testing.T, c *apiFixture, extra ...func(chi.Router)) *routeServer {
	t.Helper()
	r := chi.NewRouter()
	c.SetupRoutes(r)
	for _, mount := range extra {
		mount(r)
	}
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	return &routeServer{t: t, srv: srv}
}

// routeSession is one signed-in browser session against a routeServer.
type routeSession struct {
	t      *testing.T
	base   string
	client *http.Client
	csrf   string
}

// signIn logs in as an account mkTestUser created (password "password1").
func (s *routeServer) signIn(username string) *routeSession {
	s.t.Helper()
	jar, _ := cookiejar.New(nil)
	session := &routeSession{t: s.t, base: s.srv.URL, client: &http.Client{Jar: jar}}
	resp, body := session.do(http.MethodPost, "/api/auth/login", "", map[string]string{"username": username, "password": "password1"})
	if resp.StatusCode != http.StatusOK {
		s.t.Fatalf("login %s: %d %s", username, resp.StatusCode, body)
	}
	var auth struct {
		CSRF string `json:"csrf_token"`
	}
	_ = json.Unmarshal(body, &auth)
	session.csrf = auth.CSRF
	return session
}

// do sends one request in the interface language locale ("" sends none). A string body is sent as
// it is, any other non-nil body as JSON.
func (s *routeSession) do(method, path, locale string, body any) (*http.Response, []byte) {
	s.t.Helper()
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		reader = bytes.NewReader([]byte(b))
	default:
		data, err := json.Marshal(b)
		if err != nil {
			s.t.Fatal(err)
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequest(method, s.base+path, reader)
	if err != nil {
		s.t.Fatal(err)
	}
	if reader != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if locale != "" {
		req.Header.Set("X-App-Locale", locale)
		req.Header.Set("Accept-Language", locale)
	}
	if s.csrf != "" {
		req.Header.Set("X-CSRF-Token", s.csrf)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		s.t.Fatalf("%s %s: %v", method, path, err)
	}
	data, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	return resp, data
}

// call sends one request, asserts its status and decodes the JSON body into out when out is non-nil.
func (s *routeSession) call(method, path string, body any, want int, out any) []byte {
	s.t.Helper()
	resp, data := s.do(method, path, "", body)
	if resp.StatusCode != want {
		s.t.Fatalf("%s %s: %d want %d %s", method, path, resp.StatusCode, want, data)
	}
	if out != nil {
		if err := json.Unmarshal(data, out); err != nil {
			s.t.Fatalf("%s %s: %v %s", method, path, err, data)
		}
	}
	return data
}

// refusalAnswer is what one refused request answered in each interface language.
type refusalAnswer struct {
	// Body is the zh-CN answer decoded as a JSON object.
	Body map[string]any
	// Header is the zh-CN answer's header.
	Header http.Header
	// ZH and EN are the error messages in zh-CN and en-US.
	ZH, EN string
}

// refused sends the request once per interface language, asserts both answers carry status and
// code, and returns what they said.
func (s *routeSession) refused(method, path string, body any, status int, code string) refusalAnswer {
	s.t.Helper()
	var out refusalAnswer
	for _, locale := range []string{"zh-CN", "en-US"} {
		resp, data := s.do(method, path, locale, body)
		var answer map[string]any
		if err := json.Unmarshal(data, &answer); err != nil {
			s.t.Fatalf("%s %s (%s): %v %s", method, path, locale, err, data)
		}
		if resp.StatusCode != status || answer["code"] != code {
			s.t.Fatalf("%s %s (%s): %d %s want %d code %q", method, path, locale, resp.StatusCode, data, status, code)
		}
		message, _ := answer["error"].(string)
		if locale == "zh-CN" {
			out.Body, out.Header, out.ZH = answer, resp.Header, message
		} else {
			out.EN = message
		}
	}
	return out
}
