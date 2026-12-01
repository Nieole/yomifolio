// 本文件是后端 HTTP API 层的回归测试，聚焦个人系列短评与推荐缓存这两条每用户业务线的边界与双路径
// （uid==0 全局旧路径 vs uid>0 每用户路径），以及筛选参数解析、角色写权限、阅读协议 Basic 鉴权。
// 测试直接调用处理器（注入 userCtxKey 模拟已登录会话）或经真实 chi 路由（authGate）验证中间件行为，
// 断言真实用户可观察结果，而非实现细节。

package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"yomifolio/internal/recommendation"

	"github.com/go-chi/chi/v5"

	"yomifolio/internal/database"
)

// withUserContext 把一个已登录用户注入请求上下文（等价于 authGate 解析会话后的效果），
// 让直接调用的处理器里 currentUserID 返回该用户 id，从而走每用户进度路径。
func withUserContext(req *http.Request, user database.User) *http.Request {
	return req.WithContext(context.WithValue(req.Context(), userCtxKey, user))
}

// mkTestUser 建一个站点账户（密码固定 password1），返回其 User 供上下文注入与断言。
func mkTestUser(t *testing.T, store database.Store, username, role string) database.User {
	t.Helper()
	hash, err := hashPassword("password1")
	if err != nil {
		t.Fatalf("hashPassword: %v", err)
	}
	u, err := store.CreateUser(context.Background(), database.CreateUserParams{
		Username:     username,
		PasswordHash: hash,
		Role:         role,
	})
	if err != nil {
		t.Fatalf("CreateUser %s: %v", username, err)
	}
	return u
}

// ---- 筛选参数解析 ----

func TestParseFilterQueryHelpers(t *testing.T) {
	readStateCases := []struct{ in, want string }{
		{"unread", "unread"},
		{"reading", "reading"},
		{"completed", "completed"},
		{"READING", "reading"},         // 归一化大小写
		{"  Completed  ", "completed"}, // 去空白 + 归一化
		{"", ""},                       // 空 = 不筛选
		{"finished", ""},               // 未识别 = 不筛选
		{"unreadx", ""},                // 近似但不匹配
	}
	for _, tc := range readStateCases {
		if got := parseReadState(tc.in); got != tc.want {
			t.Errorf("parseReadState(%q)=%q want %q", tc.in, got, tc.want)
		}
	}

	// parseOptionalFloat：空/空白/非法 -> nil；合法（含负、零、科学计数）-> 指针值。
	if got := parseOptionalFloat(""); got != nil {
		t.Errorf("parseOptionalFloat(\"\") want nil got %v", *got)
	}
	if got := parseOptionalFloat("   "); got != nil {
		t.Errorf("parseOptionalFloat blank want nil")
	}
	if got := parseOptionalFloat("abc"); got != nil {
		t.Errorf("parseOptionalFloat(bad) want nil")
	}
	if got := parseOptionalFloat("3.5"); got == nil || *got != 3.5 {
		t.Errorf("parseOptionalFloat(3.5) got %v", got)
	}
	if got := parseOptionalFloat(" -2 "); got == nil || *got != -2 {
		t.Errorf("parseOptionalFloat(-2) got %v", got)
	}
	if got := parseOptionalFloat("0"); got == nil || *got != 0 {
		t.Errorf("parseOptionalFloat(0) got %v", got)
	}
	if got := parseOptionalFloat("1e3"); got == nil || *got != 1000 {
		t.Errorf("parseOptionalFloat(1e3) got %v", got)
	}

	// parseNonNegativeInt：空/非法/负数 -> 0；合法非负 -> 值。
	nnCases := []struct {
		in   string
		want int
	}{
		{"", 0},
		{"abc", 0},
		{"-5", 0}, // 负数按不筛选处理
		{"0", 0},
		{"42", 42},
		{" 7 ", 7},
		{"3.5", 0}, // Atoi 拒绝小数
	}
	for _, tc := range nnCases {
		if got := parseNonNegativeInt(tc.in); got != tc.want {
			t.Errorf("parseNonNegativeInt(%q)=%d want %d", tc.in, got, tc.want)
		}
	}
}

// ---- 个人系列短评：评分区间 / 清空 / 每用户 / GET / DELETE ----

func TestSeriesReviewRatingValidationAndClearOnEmpty(t *testing.T) {
	controller, store, _, rootDir := newTestController(t)
	_, series, _ := seedBookFixture(t, store, rootDir, "Lib", "Series", "book.cbz", 10)
	ctx := context.Background()
	user := mkTestUser(t, store, "erin", database.RoleRegular)
	sid := strconv.FormatInt(series.ID, 10)

	put := func(u *database.User, body string) *httptest.ResponseRecorder {
		req := requestWithRouteParam(http.MethodPut, "/x", []byte(body), "seriesId", sid)
		if u != nil {
			req = withUserContext(req, *u)
		}
		rec := httptest.NewRecorder()
		controller.reader.putSeriesReview(rec, req)
		return rec
	}

	// 评分越界 -> 400（该校验在 uid 判断之前）。
	for _, bad := range []string{`{"rating":6}`, `{"rating":-1}`, `{"rating":5.5}`} {
		if rec := put(&user, bad); rec.Code != http.StatusBadRequest {
			t.Fatalf("rating %s want 400 got %d", bad, rec.Code)
		}
	}
	// 非法 series id -> 400。
	badRec := httptest.NewRecorder()
	controller.reader.putSeriesReview(badRec, withUserContext(requestWithRouteParam(http.MethodPut, "/x", []byte(`{"rating":3}`), "seriesId", "abc"), user))
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("invalid series id want 400 got %d", badRec.Code)
	}

	// 边界评分 0 与 5 均接受。
	if rec := put(&user, `{"rating":0,"review":"meh"}`); rec.Code != http.StatusOK {
		t.Fatalf("rating 0 want 200 got %d body=%s", rec.Code, rec.Body.String())
	}
	if rec := put(&user, `{"rating":5,"review":"great"}`); rec.Code != http.StatusOK {
		t.Fatalf("rating 5 want 200 got %d", rec.Code)
	}
	rv, found, _ := store.GetUserSeriesReview(ctx, user.ID, series.ID)
	if !found || !rv.Rating.Valid || rv.Rating.Float64 != 5 || rv.Review != "great" {
		t.Fatalf("stored review unexpected: %+v (found=%v)", rv, found)
	}

	// 评分空 + 短评仅空白 -> 清空该条，exists=false，且库中删除。
	rec := put(&user, `{"review":"   "}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear want 200 got %d", rec.Code)
	}
	var resp seriesReviewResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Exists {
		t.Fatalf("empty review should clear -> exists=false, got %+v", resp)
	}
	if _, found, _ := store.GetUserSeriesReview(ctx, user.ID, series.ID); found {
		t.Fatal("review should be deleted from store")
	}

	// 未登录 PUT 为空操作，返回 exists=false，且不落库。
	anon := put(nil, `{"rating":3,"review":"anon"}`)
	if anon.Code != http.StatusOK {
		t.Fatalf("anon put want 200 got %d", anon.Code)
	}
	_ = json.Unmarshal(anon.Body.Bytes(), &resp)
	if resp.Exists {
		t.Fatalf("anon put should be no-op exists=false, got %+v", resp)
	}
}

func TestSeriesReviewPerUserGetAndDelete(t *testing.T) {
	controller, store, _, rootDir := newTestController(t)
	_, series, _ := seedBookFixture(t, store, rootDir, "Lib", "Series", "book.cbz", 10)
	ctx := context.Background()
	userA := mkTestUser(t, store, "amy", database.RoleRegular)
	userB := mkTestUser(t, store, "ben", database.RoleRegular)
	sid := strconv.FormatInt(series.ID, 10)

	ratingA := 4.5
	if err := store.UpsertUserSeriesReview(ctx, userA.ID, series.ID, &ratingA, "loved it"); err != nil {
		t.Fatalf("seed review: %v", err)
	}

	get := func(u *database.User) seriesReviewResponse {
		req := requestWithRouteParam(http.MethodGet, "/x", nil, "seriesId", sid)
		if u != nil {
			req = withUserContext(req, *u)
		}
		rec := httptest.NewRecorder()
		controller.reader.getSeriesReview(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("get review want 200 got %d", rec.Code)
		}
		var resp seriesReviewResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		return resp
	}

	if ra := get(&userA); !ra.Exists || ra.Rating == nil || *ra.Rating != 4.5 || ra.Review != "loved it" {
		t.Fatalf("A should see own review, got %+v", ra)
	}
	if rb := get(&userB); rb.Exists {
		t.Fatalf("B must not see A's review, got %+v", rb)
	}
	if anon := get(nil); anon.Exists {
		t.Fatalf("anon should get exists=false, got %+v", anon)
	}

	// A 删除自己的短评。
	delRec := httptest.NewRecorder()
	controller.reader.deleteSeriesReview(delRec, withUserContext(requestWithRouteParam(http.MethodDelete, "/x", nil, "seriesId", sid), userA))
	if delRec.Code != http.StatusOK {
		t.Fatalf("delete want 200 got %d", delRec.Code)
	}
	if _, found, _ := store.GetUserSeriesReview(ctx, userA.ID, series.ID); found {
		t.Fatal("A review should be gone after delete")
	}
}

// ---- 角色写权限：普通用户个人写放行，管理写拒绝 ----

func TestRegularUserPersonalWritesVsAdminWrites(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	ctx := context.Background()
	_, series, book := seedBookFixture(t, store, rootDir, "Lib", "Series", "book.cbz", 10)
	_ = mkTestUser(t, store, "admin", database.RoleAdmin)
	reg := mkTestUser(t, store, "reg", database.RoleRegular)

	r := chi.NewRouter()
	c.SetupRoutes(r)
	srv := httptest.NewServer(r)
	defer srv.Close()

	cl := newAuthClient(t)
	resp, data := authDo(t, cl, http.MethodPost, srv.URL+"/api/auth/login", "", map[string]string{"username": "reg", "password": "password1"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("regular login want 200 got %d", resp.StatusCode)
	}
	var sr authSessionResponse
	_ = json.Unmarshal(data, &sr)
	csrf := sr.CSRFToken
	if csrf == "" {
		t.Fatal("expected csrf token from login")
	}

	sid := strconv.FormatInt(series.ID, 10)
	bid := strconv.FormatInt(book.ID, 10)

	// 放行：个人短评、单本进度、批量进度。
	if resp, _ := authDo(t, cl, http.MethodPut, srv.URL+"/api/series/"+sid+"/review", csrf, map[string]any{"rating": 4, "review": "nice"}); resp.StatusCode != http.StatusOK {
		t.Fatalf("regular review PUT want 200 got %d", resp.StatusCode)
	}
	if resp, _ := authDo(t, cl, http.MethodPost, srv.URL+"/api/books/"+bid+"/progress", csrf, map[string]int{"page": 3}); resp.StatusCode != http.StatusOK {
		t.Fatalf("regular progress POST want 200 got %d", resp.StatusCode)
	}
	if resp, _ := authDo(t, cl, http.MethodPost, srv.URL+"/api/books/bulk-progress", csrf, map[string]any{"book_ids": []int64{book.ID}, "is_read": true}); resp.StatusCode != http.StatusOK {
		t.Fatalf("regular bulk-progress want 200 got %d", resp.StatusCode)
	}

	// 拒绝：建库、系列刮削、删除书（管理写）。
	if resp, _ := authDo(t, cl, http.MethodPost, srv.URL+"/api/libraries", csrf, map[string]any{"name": "X", "path": rootDir}); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("regular create library want 403 got %d", resp.StatusCode)
	}
	if resp, _ := authDo(t, cl, http.MethodPost, srv.URL+"/api/series/"+sid+"/scrape", csrf, map[string]any{}); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("regular series scrape want 403 got %d", resp.StatusCode)
	}
	if resp, _ := authDo(t, cl, http.MethodPost, srv.URL+"/api/books/remove", csrf, map[string]any{"book_ids": []int64{book.ID}}); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("regular book remove want 403 got %d", resp.StatusCode)
	}

	// 个人短评确实写入 regular 名下。
	if _, found, _ := store.GetUserSeriesReview(ctx, reg.ID, series.ID); !found {
		t.Fatal("regular user's review should be stored under their own id")
	}
}

// ---- 阅读协议 OPDS：Basic 鉴权 + 关闭优先于鉴权 ----

func TestOPDSProtocolBasicAuth(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	ctx := context.Background()
	seedBookFixture(t, store, rootDir, "Lib", "Series", "book.cbz", 10)

	cfg := c.currentConfig()
	cfg.Protocols.OPDS.Enabled = true
	c.config.Replace(&cfg)

	r := chi.NewRouter()
	c.SetupOPDSRoutes(r)
	srv := httptest.NewServer(r)
	defer srv.Close()
	url := srv.URL + "/opds/v1.2/"

	get := func(setCreds func(*http.Request)) int {
		req, _ := http.NewRequest(http.MethodGet, url, nil)
		if setCreds != nil {
			setCreds(req)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("GET: %v", err)
		}
		resp.Body.Close()
		return resp.StatusCode
	}

	// 首启（无账户）：直通 200。
	if code := get(nil); code != http.StatusOK {
		t.Fatalf("setup-mode OPDS should pass, got %d", code)
	}

	// 建账户后锁定。
	hash, _ := hashPassword("password1")
	if _, err := store.CreateUser(ctx, database.CreateUserParams{Username: "reader", PasswordHash: hash, Role: database.RoleRegular}); err != nil {
		t.Fatalf("create user: %v", err)
	}
	if code := get(nil); code != http.StatusUnauthorized {
		t.Fatalf("no creds want 401 got %d", code)
	}
	if code := get(func(req *http.Request) { req.SetBasicAuth("reader", "wrong") }); code != http.StatusUnauthorized {
		t.Fatalf("wrong creds want 401 got %d", code)
	}
	if code := get(func(req *http.Request) { req.SetBasicAuth("reader", "password1") }); code != http.StatusOK {
		t.Fatalf("valid creds want 200 got %d", code)
	}

	// 协议关闭优先于鉴权：即便凭据正确也 404。
	cfg2 := c.currentConfig()
	cfg2.Protocols.OPDS.Enabled = false
	c.config.Replace(&cfg2)
	if code := get(func(req *http.Request) { req.SetBasicAuth("reader", "password1") }); code != http.StatusNotFound {
		t.Fatalf("disabled OPDS want 404 even with valid creds, got %d", code)
	}
}

// TestRecommendationCacheIsPartitionedPerUser 锁住 AI 推荐的按用户分区。
//
// 推荐基于该用户的阅读历史算出，缓存键必须带上 user：仅按 locale 分区会让所有人
// 共用同一份结果——既没有个人化，也把彼此的阅读偏好互相泄露。
func TestRecommendationCacheIsPartitionedPerUser(t *testing.T) {
	controller, store, _, _ := newTestController(t)
	userA := mkTestUser(t, store, "alice", database.RoleRegular)
	userB := mkTestUser(t, store, "bob", database.RoleRegular)

	// 只给 A 预置缓存。
	controller.recommendations.StoreAt(controller.recommendations.SnapshotGen(), recommendation.Key("zh-CN", userA.ID), []recommendation.Item{{
		SeriesID: 1, Title: "alice pick",
	}})

	if got := controller.recommendations.Cached(recommendation.Key("zh-CN", userA.ID)); len(got) != 1 {
		t.Fatalf("A should hit its own cache, got %+v", got)
	}
	if got := controller.recommendations.Cached(recommendation.Key("zh-CN", userB.ID)); got != nil {
		t.Fatalf("B must not read A's recommendations, got %+v", got)
	}
	// 同一用户不同语言仍是独立分区。
	if got := controller.recommendations.Cached(recommendation.Key("en-US", userA.ID)); got != nil {
		t.Fatalf("locale partition leaked, got %+v", got)
	}
}
