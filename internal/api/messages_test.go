package api

import "testing"

// TestAPITextLocalization 验证后端 HTTP 响应文案表 apiText 的 locale 选择与回退语义，
// 并强制 zh-CN 与 en-US 两张表 key 完全一致（防止新增文案时漏配一侧）。
func TestAPITextLocalization(t *testing.T) {
	if got := apiText("zh-CN", "auth.token_required"); got != "需要有效的访问令牌" {
		t.Fatalf("zh-CN auth.token_required = %q", got)
	}
	if got := apiText("en-US", "auth.token_required"); got != "A valid access token is required" {
		t.Fatalf("en-US auth.token_required = %q", got)
	}
	// 未知 locale 回退 zh-CN
	if got := apiText("fr-FR", "auth.token_required"); got != "需要有效的访问令牌" {
		t.Fatalf("unknown locale fallback = %q", got)
	}
	// 未知 key 回退 key 本身
	if got := apiText("en-US", "nope.no_such_key"); got != "nope.no_such_key" {
		t.Fatalf("unknown key = %q", got)
	}
	for k := range apiMessages["zh-CN"] {
		if _, ok := apiMessages["en-US"][k]; !ok {
			t.Errorf("en-US table missing key %q present in zh-CN", k)
		}
	}
	for k := range apiMessages["en-US"] {
		if _, ok := apiMessages["zh-CN"][k]; !ok {
			t.Errorf("zh-CN table missing key %q present in en-US", k)
		}
	}
}
