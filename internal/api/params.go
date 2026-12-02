package api

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
)

// parseID reads the path parameter param as an ID. Anything but a positive integer is
// errInvalidID, which a typed route answers as the invalid_id refusal.
func parseID(r *http.Request, param string) (int64, error) {
	id, err := strconv.ParseInt(chi.URLParam(r, param), 10, 64)
	if err != nil || id <= 0 {
		return 0, fmt.Errorf("%w: %s %q", errInvalidID, param, chi.URLParam(r, param))
	}
	return id, nil
}

// rawPathID reads the path parameter param as any integer. Mihon, OPDS and the binary routes
// answer IDs their own way and keep it.
func rawPathID(r *http.Request, param string) (int64, error) {
	return strconv.ParseInt(chi.URLParam(r, param), 10, 64)
}

// parseQueryInt reads the query parameter name as an integer, fallback when it is absent or blank.
// Anything else is errInvalidQuery, which a typed route answers as the invalid_query refusal.
func parseQueryInt(r *http.Request, name string, fallback int) (int, error) {
	raw := strings.TrimSpace(r.URL.Query().Get(name))
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return 0, fmt.Errorf("%w: %s %q", errInvalidQuery, name, raw)
	}
	return value, nil
}

// parseQueryBool reads the query parameter name as a yes or no: 1, true, yes or on, and 0, false, no
// or off, in any case. An absent or blank value is no; anything else is errInvalidQuery, which a typed
// route answers as the invalid_query refusal.
func parseQueryBool(r *http.Request, name string) (bool, error) {
	raw := strings.TrimSpace(r.URL.Query().Get(name))
	switch strings.ToLower(raw) {
	case "", "0", "false", "no", "off":
		return false, nil
	case "1", "true", "yes", "on":
		return true, nil
	}
	return false, fmt.Errorf("%w: %s %q", errInvalidQuery, name, raw)
}

// parseQueryIntIn reads the query parameter name as an integer from least to most, fallback when it is
// absent or blank. Anything else, a number out of that range included, is errInvalidQuery.
func parseQueryIntIn(r *http.Request, name string, fallback, least, most int) (int, error) {
	if strings.TrimSpace(r.URL.Query().Get(name)) == "" {
		return fallback, nil
	}
	value, err := parseQueryInt(r, name, fallback)
	if err != nil {
		return 0, err
	}
	if value < least || value > most {
		return 0, fmt.Errorf("%w: %s %d is not from %d to %d", errInvalidQuery, name, value, least, most)
	}
	return value, nil
}

// optionalPositiveQueryInt reads the query parameter name as a positive integer, 0 when it is absent
// or blank. Anything else is errInvalidQuery, which a typed route answers as the invalid_query refusal.
func optionalPositiveQueryInt(r *http.Request, name string) (int, error) {
	raw := strings.TrimSpace(r.URL.Query().Get(name))
	if raw == "" {
		return 0, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value <= 0 {
		return 0, fmt.Errorf("%w: %s %q", errInvalidQuery, name, raw)
	}
	return value, nil
}

// requiredQueryInt64 reads the query parameter name as an integer the request must carry. A missing
// or unreadable value is errInvalidQuery, which a typed route answers as the invalid_query refusal.
func requiredQueryInt64(r *http.Request, name string) (int64, error) {
	raw := strings.TrimSpace(r.URL.Query().Get(name))
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%w: %s %q", errInvalidQuery, name, raw)
	}
	return value, nil
}

// 分页与列表规模的统一上界。
//
// 所有分页/列表端点必须复用这套钳制，不得各自实现：limit 不设上限会让端点被要求
// 返回整库；page 不设上限时 (page-1)*limit 会溢出 int，OPDS 侧算出负 start 后切片直接 panic。
const (
	// maxPageNumber 是任何分页端点允许的最大页码。
	// 取值只需保证 maxPageNumber * maxListLimit 远小于 int64 上限即可安全计算 offset，
	// 同时又远大于任何真实客户端会翻到的页数。
	maxPageNumber = 100_000
	// maxListLimit 是单次列表请求允许返回的最大条数。
	maxListLimit = 500

	// 外部元数据源的搜索分页上限。这两个值会原样透传给第三方 API，
	// 上限比站内列表更严：既是保护自己的配额，也是不去踩对方的限流。
	maxScrapeSearchLimit  = 50
	maxScrapeSearchOffset = 1000

	// maxExternalTransferSeries 是外部库传输一次能选多少个系列。
	// 与阅读批量系列选择上限同量级：这个端点收到的也是系列 id，
	// 每个都会被展开成整个系列的书，再逐本读盘拷贝到外接盘。
	maxExternalTransferSeries = 2000
)

// clampLimit 解析 limit 型参数并钳到 [1, max]。
// 空串或非法值回落到 def；超过 max 一律截到 max（而非报错，保持列表接口的宽松语义）。
func clampLimit(raw string, def, max int) int {
	if max <= 0 {
		max = maxListLimit
	}
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value <= 0 {
		value = def
	}
	if value > max {
		value = max
	}
	if value < 1 {
		value = 1
	}
	return value
}

// clampPage 解析 page 型参数并钳到 [1, maxPageNumber]。
func clampPage(raw string) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value < 1 {
		return 1
	}
	if value > maxPageNumber {
		return maxPageNumber
	}
	return value
}

// queryLimit / queryPage 是直接从请求取值的便捷包装。
func queryLimit(r *http.Request, key string, def, max int) int {
	return clampLimit(r.URL.Query().Get(key), def, max)
}

func queryPage(r *http.Request, key string) int {
	return clampPage(r.URL.Query().Get(key))
}

// pageOffset 由已钳制的 page/limit 算出偏移量。
// 两个入参都过了上面的钳制时，乘积恒在 int64 安全范围内，不会像旧代码那样溢出成负数。
func pageOffset(page, limit int) int64 {
	if page < 1 {
		page = 1
	}
	if limit < 1 {
		limit = 1
	}
	return int64(page-1) * int64(limit)
}

// 请求体大小上限。
//
// 未鉴权的 /api/auth/login、KOReader 协议端点必须有 body 闸门：json.Decode 会把整个
// body 读进内存，不设上限就能被单个巨型 JSON 打爆内存。这里统一在中间件层设闸，
// 只有明确需要大 body 的上传端点走放宽档。
const (
	// defaultMaxRequestBody 覆盖所有 JSON 端点。1 MiB 足够放下最大的批量操作载荷
	// （约十万个 int64 ID），同时把未鉴权端点的内存放大面收敛掉。
	defaultMaxRequestBody int64 = 1 << 20
	// uploadMaxRequestBody 用于封面上传这类 multipart 端点，在图片上限之上留出表单开销。
	uploadMaxRequestBody int64 = maxCoverUploadBytes + (1 << 20)
)

// bodyLimitExemptSuffixes 列出需要放宽 body 上限的路径后缀（上传类端点）。
var bodyLimitExemptSuffixes = []string{
	"/cover/upload",
}

// RequestBodyLimit 给每个请求的 Body 套上 http.MaxBytesReader。
// 超限时后续的 Decode/ParseMultipartForm 会拿到错误，handler 的既有错误分支即可回 400，
// 且底层不会真的把超量字节读进内存。
func RequestBodyLimit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Body != nil && r.Body != http.NoBody {
			limit := defaultMaxRequestBody
			for _, suffix := range bodyLimitExemptSuffixes {
				if strings.HasSuffix(r.URL.Path, suffix) {
					limit = uploadMaxRequestBody
					break
				}
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		next.ServeHTTP(w, r)
	})
}

// contentDispositionAttachment 生成同时兼容新旧客户端的下载文件名头。
//
// filename= 只允许 ASCII，直接塞中文卷名会让浏览器保存出乱码文件名；RFC 5987 的
// filename*= 才能携带 UTF-8。两者并存：老客户端读前者、新客户端优先后者。
// serveBookFile 早就这么写了，ComicInfo 的两个导出端点却只发 ASCII 版，
// 于是中文标题导出后文件名全是乱码——这里抽出来供三处共用。
func contentDispositionAttachment(asciiFallback, utf8Name string) string {
	if strings.TrimSpace(asciiFallback) == "" {
		asciiFallback = "download"
	}
	if strings.TrimSpace(utf8Name) == "" {
		utf8Name = asciiFallback
	}
	return fmt.Sprintf("attachment; filename=%q; filename*=UTF-8''%s", asciiFallback, url.PathEscape(utf8Name))
}
