// 设置页的 KOReader 管理：同步设置、设备账户、诊断与相关运行，经类型化路由登记。设备端的 kosync
// 协议由 SetupKOReaderRoutes 挂载，不经 adapter。

package api

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/configuration"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	ksvc "yomifolio/internal/koreader"
	"yomifolio/internal/task"
)

// mountKOReader serves the settings page's KOReader section. Every path is administrator-only
// (isAdminOnlyPath), reads included.
func (c *administrationHTTP) mountKOReader(r chi.Router) {
	refusals := koreaderRefusals
	jsonRoute(r, http.MethodGet, "/system/koreader", http.StatusOK, refusals, c.getKOReaderSettings)
	jsonBodyRoute(r, http.MethodPost, "/system/koreader", http.StatusOK, refusals, c.updateKOReaderSettings)
	jsonRoute(r, http.MethodGet, "/system/koreader/accounts", http.StatusOK, refusals, c.listKOReaderAccounts)
	jsonBodyRoute(r, http.MethodPost, "/system/koreader/accounts", http.StatusCreated, refusals, c.createKOReaderAccount)
	jsonRoute(r, http.MethodPost, "/system/koreader/accounts/{accountId}/rotate-key", http.StatusOK, refusals, c.rotateKOReaderAccountKey)
	jsonBodyRoute(r, http.MethodPost, "/system/koreader/accounts/{accountId}/toggle", http.StatusOK, refusals, c.toggleKOReaderAccount)
	jsonRoute(r, http.MethodDelete, "/system/koreader/accounts/{accountId}", http.StatusOK, refusals, c.deleteKOReaderAccount)
	jsonRoute(r, http.MethodGet, "/system/koreader/unmatched", http.StatusOK, refusals, c.listKOReaderUnmatched)
	jsonRoute(r, http.MethodGet, "/system/koreader/devices", http.StatusOK, refusals, c.getKOReaderDeviceDiagnostics)
	jsonRoute(r, http.MethodDelete, "/system/koreader/progress/{progressId}", http.StatusOK, refusals, c.resetKOReaderProgress)
}

// mountKOReaderRuns serves the KOReader section's runs: rebuilding the match index, applying changed
// match rules and reconciling unmatched progress. Each answers 202; the run itself arrives in the task
// center, and one that cannot start answers a shared refusal.
func (c *maintenanceHTTP) mountKOReaderRuns(r chi.Router) {
	jsonRoute(r, http.MethodPost, "/system/koreader/rebuild-hashes", http.StatusAccepted, nil, c.rebuildKOReaderHashes)
	jsonRoute(r, http.MethodPost, "/system/koreader/apply-matching", http.StatusAccepted, nil, c.applyKOReaderMatching)
	jsonRoute(r, http.MethodPost, "/system/koreader/reconcile", http.StatusAccepted, nil, c.reconcileKOReaderProgress)
}

// KOReaderSystemResponse is the published KOReader sync settings with the sync figures.
type KOReaderSystemResponse struct {
	Enabled             bool   `json:"enabled"`
	BasePath            string `json:"base_path"`
	AllowRegistration   bool   `json:"allow_registration"`
	MatchMode           string `json:"match_mode"`
	PathIgnoreExtension bool   `json:"path_ignore_extension"`
	PathMatchDepth      int    `json:"path_match_depth"`
	AccountCount        int64  `json:"account_count"`
	EnabledAccountCount int64  `json:"enabled_account_count"`
	// LatestError is the latest sync failure's message; null when no sync has failed.
	LatestError *string           `json:"latest_error"`
	Stats       KOReaderSyncStats `json:"stats"`
	// configVersion is the configuration version these settings were read at, answered as the ETag.
	configVersion string
}

func (v KOReaderSystemResponse) version() string { return v.configVersion }

// KOReaderSyncStats are the sync figures: the accounts, the books indexed for matching, the matched
// and unmatched device progress, and when a device last synced (null before any did).
type KOReaderSyncStats struct {
	Configured             bool    `json:"configured"`
	HasPassword            bool    `json:"has_password"`
	HasValidSyncKey        bool    `json:"has_valid_sync_key"`
	Username               string  `json:"username"`
	AccountCount           int64   `json:"account_count"`
	EnabledAccountCount    int64   `json:"enabled_account_count"`
	TotalBooks             int64   `json:"total_books"`
	HashedBooks            int64   `json:"hashed_books"`
	UnmatchedProgressCount int64   `json:"unmatched_progress_count"`
	MatchedProgressCount   int64   `json:"matched_progress_count"`
	LatestSyncAt           *string `json:"latest_sync_at"`
}

// UpdateKOReaderSettingsRequest is the KOReader settings form a save sends.
type UpdateKOReaderSettingsRequest struct {
	Enabled             bool   `json:"enabled"`
	BasePath            string `json:"base_path"`
	AllowRegistration   bool   `json:"allow_registration"`
	MatchMode           string `json:"match_mode"`
	PathIgnoreExtension bool   `json:"path_ignore_extension"`
}

// CreateKOReaderAccountRequest names a new device account.
type CreateKOReaderAccountRequest struct {
	Username string `json:"username"`
}

// ToggleKOReaderAccountRequest enables or disables a device account.
type ToggleKOReaderAccountRequest struct {
	Enabled bool `json:"enabled"`
}

// KOReaderAccountResponse is one device account with the sync key a device signs in with.
type KOReaderAccountResponse struct {
	ID          int64   `json:"id"`
	Username    string  `json:"username"`
	SyncKey     string  `json:"sync_key"`
	Enabled     bool    `json:"enabled"`
	CreatedAt   string  `json:"created_at"`
	UpdatedAt   string  `json:"updated_at"`
	LastUsedAt  *string `json:"last_used_at"`
	LatestError *string `json:"latest_error"`
}

// KOReaderAccountDeleted is what deleting a device account tells the page, in the interface language.
type KOReaderAccountDeleted struct {
	Message string `json:"message"`
}

// KOReaderProgressReset is the device progress record a reset removed.
type KOReaderProgressReset struct {
	Message  string `json:"message"`
	ID       int64  `json:"id"`
	Username string `json:"username"`
	Document string `json:"document"`
}

// KOReaderUnmatchedItem is device progress no local book matched, with what to check.
type KOReaderUnmatchedItem struct {
	ID            int64   `json:"id"`
	Document      string  `json:"document"`
	NormalizedKey string  `json:"normalized_key"`
	Device        string  `json:"device"`
	DeviceID      string  `json:"device_id"`
	Percentage    float64 `json:"percentage"`
	UpdatedAt     string  `json:"updated_at"`
	Suggestion    string  `json:"suggestion"`
}

// KOReaderDeviceDiagnosticsResponse is each syncing device's health and the recent conflicts.
type KOReaderDeviceDiagnosticsResponse struct {
	Summary   KOReaderDeviceDiagnosticsSummary `json:"summary"`
	Devices   []KOReaderDeviceItem             `json:"devices"`
	Conflicts []KOReaderDeviceConflictItem     `json:"conflicts"`
}

type KOReaderDeviceDiagnosticsSummary struct {
	DeviceCount        int   `json:"device_count"`
	HealthyDevices     int   `json:"healthy_devices"`
	AttentionDevices   int   `json:"attention_devices"`
	TotalRecords       int64 `json:"total_records"`
	MatchedRecords     int64 `json:"matched_records"`
	UnmatchedRecords   int64 `json:"unmatched_records"`
	ConflictCount      int   `json:"conflict_count"`
	ErrorConflictCount int   `json:"error_conflict_count"`
}

type KOReaderDeviceItem struct {
	Key              string                    `json:"key"`
	Username         string                    `json:"username"`
	Device           string                    `json:"device"`
	DeviceID         string                    `json:"device_id"`
	Health           string                    `json:"health"`
	TotalRecords     int64                     `json:"total_records"`
	MatchedRecords   int64                     `json:"matched_records"`
	UnmatchedRecords int64                     `json:"unmatched_records"`
	LatestSyncAt     *string                   `json:"latest_sync_at"`
	LatestDocument   string                    `json:"latest_document"`
	LatestMatchedBy  string                    `json:"latest_matched_by"`
	LatestError      *string                   `json:"latest_error"`
	MatchMethods     []KOReaderMatchMethodItem `json:"match_methods"`
	Suggestion       string                    `json:"suggestion"`
}

type KOReaderMatchMethodItem struct {
	Method string `json:"method"`
	Count  int64  `json:"count"`
}

type KOReaderDeviceConflictItem struct {
	// ID 是 "<来源表>:<主键>" 形式的复合标识，只用于前端 key，不是任何接口的入参。
	//
	// 不能是裸整数：这个列表是 koreader_progress 与 koreader_sync_events 的 UNION ALL，
	// 两张表各有独立的 AUTOINCREMENT、都从 1 开始，同一个 id 同时是两边的合法主键。
	// 裸整数一旦被前端当进度主键传给「重置进度」，删掉的就是另一台设备的阅读进度。
	ID          string `json:"id"`
	SourceTable string `json:"source_table"`
	// ProgressID 只在这一行确实对应一条进度记录时才有值；「重置进度」只能用它。
	ProgressID    *int64  `json:"progress_id"`
	Type          string  `json:"type"`
	Severity      string  `json:"severity"`
	Username      string  `json:"username"`
	Device        string  `json:"device"`
	DeviceID      string  `json:"device_id"`
	Document      string  `json:"document"`
	NormalizedKey string  `json:"normalized_key"`
	BookID        *int64  `json:"book_id"`
	MatchedBy     string  `json:"matched_by"`
	Status        string  `json:"status"`
	Message       string  `json:"message"`
	Percentage    float64 `json:"percentage"`
	UpdatedAt     string  `json:"updated_at"`
	Suggestion    string  `json:"suggestion"`
}

// getKOReaderSettings reads the published KOReader settings with the sync figures, at the
// configuration version a save of them names in If-Match.
func (c *administrationHTTP) getKOReaderSettings(r *http.Request) (KOReaderSystemResponse, error) {
	stats, err := c.store.GetKOReaderStats(r.Context())
	if err != nil {
		return KOReaderSystemResponse{}, err
	}
	var latestError *string
	if event, failureErr := c.store.GetLatestKOReaderFailure(r.Context()); failureErr == nil {
		latestError = nonEmpty(event.Message)
	}
	if indexed, err := c.koreader.IndexedBookCount(r.Context()); err == nil {
		stats.HashedBooks = indexed
	}
	cfg := c.currentConfig()
	return KOReaderSystemResponse{
		Enabled:             cfg.KOReader.Enabled,
		BasePath:            cfg.KOReader.BasePath,
		AllowRegistration:   cfg.KOReader.AllowRegistration,
		MatchMode:           cfg.KOReader.MatchMode,
		PathIgnoreExtension: cfg.KOReader.PathIgnoreExtension,
		PathMatchDepth:      config.KOReaderPathMatchDepth,
		AccountCount:        stats.AccountCount,
		EnabledAccountCount: stats.EnabledAccountCount,
		LatestError:         latestError,
		Stats:               koreaderSyncStats(stats),
		configVersion:       c.config.Version(cfg),
	}, nil
}

func koreaderSyncStats(stats database.KOReaderStats) KOReaderSyncStats {
	view := KOReaderSyncStats{
		Configured:             stats.Configured,
		HasPassword:            stats.HasPassword,
		HasValidSyncKey:        stats.HasValidSyncKey,
		Username:               stats.Username,
		AccountCount:           stats.AccountCount,
		EnabledAccountCount:    stats.EnabledAccountCount,
		TotalBooks:             stats.TotalBooks,
		HashedBooks:            stats.HashedBooks,
		UnmatchedProgressCount: stats.UnmatchedProgressCount,
		MatchedProgressCount:   stats.MatchedProgressCount,
	}
	if stats.LatestSyncAt.Valid {
		at := stats.LatestSyncAt.Time.Format(time.RFC3339)
		view.LatestSyncAt = &at
	}
	return view
}

// updateKOReaderSettings saves the KOReader settings over the configuration version the request's
// If-Match names, and answers them as published.
func (c *administrationHTTP) updateKOReaderSettings(r *http.Request, req UpdateKOReaderSettingsRequest) (KOReaderSystemResponse, error) {
	_, err := c.configuration.SaveKOReaderSettings(r.Header.Get("If-Match"), configuration.KOReaderSettings{
		Enabled: req.Enabled, BasePath: req.BasePath, AllowRegistration: req.AllowRegistration, MatchMode: req.MatchMode, PathIgnoreExtension: req.PathIgnoreExtension,
	})
	if err != nil {
		return KOReaderSystemResponse{}, err
	}
	return c.getKOReaderSettings(r)
}

// koreaderListLimit reads the limit query parameter of a diagnostics list: 1 to 200, fallback when
// left out.
func koreaderListLimit(r *http.Request, fallback int) (int, error) {
	return parseQueryInt(r, "limit", fallback, 1, 200)
}

func (c *administrationHTTP) listKOReaderUnmatched(r *http.Request) ([]KOReaderUnmatchedItem, error) {
	limit, err := koreaderListLimit(r, 20)
	if err != nil {
		return nil, err
	}
	items, err := c.store.ListUnmatchedKOReaderProgress(r.Context(), limit)
	if err != nil {
		return nil, err
	}
	cfg := c.currentConfig()
	locale := requestLocale(r)
	result := make([]KOReaderUnmatchedItem, 0, len(items))
	for _, item := range items {
		result = append(result, KOReaderUnmatchedItem{
			ID:            item.ID,
			Document:      item.Document,
			NormalizedKey: string(ksvc.NormalizeDocumentForMatch(item.Document, cfg.KOReader.MatchMode, cfg.KOReader.PathIgnoreExtension)),
			Device:        item.Device,
			DeviceID:      item.DeviceID,
			Percentage:    item.Percentage,
			UpdatedAt:     item.UpdatedAt.Format(time.RFC3339),
			Suggestion:    koreaderUnmatchedSuggestion(locale, cfg),
		})
	}
	return result, nil
}

func (c *administrationHTTP) getKOReaderDeviceDiagnostics(r *http.Request) (KOReaderDeviceDiagnosticsResponse, error) {
	conflictLimit, err := koreaderListLimit(r, 30)
	if err != nil {
		return KOReaderDeviceDiagnosticsResponse{}, err
	}
	devices, err := c.store.ListKOReaderDeviceDiagnostics(r.Context())
	if err != nil {
		return KOReaderDeviceDiagnosticsResponse{}, err
	}
	methods, err := c.store.ListKOReaderDeviceMatchMethods(r.Context())
	if err != nil {
		return KOReaderDeviceDiagnosticsResponse{}, err
	}
	conflicts, err := c.store.ListKOReaderDeviceConflicts(r.Context(), conflictLimit)
	if err != nil {
		return KOReaderDeviceDiagnosticsResponse{}, err
	}

	cfg := c.currentConfig()
	locale := requestLocale(r)
	methodsByDevice := make(map[string][]KOReaderMatchMethodItem)
	for _, method := range methods {
		key := koreaderDeviceKey(method.Username, method.Device, method.DeviceID)
		methodsByDevice[key] = append(methodsByDevice[key], KOReaderMatchMethodItem{
			Method: method.MatchedBy,
			Count:  method.Count,
		})
	}

	response := KOReaderDeviceDiagnosticsResponse{
		Devices:   make([]KOReaderDeviceItem, 0, len(devices)),
		Conflicts: make([]KOReaderDeviceConflictItem, 0, len(conflicts)),
	}
	for _, device := range devices {
		key := koreaderDeviceKey(device.Username, device.Device, device.DeviceID)
		health := "ready"
		if device.UnmatchedRecords > 0 {
			health = "needs_reconcile"
		}
		if strings.TrimSpace(device.LatestError) != "" {
			health = "error"
		}
		if health == "ready" {
			response.Summary.HealthyDevices++
		} else {
			response.Summary.AttentionDevices++
		}
		response.Summary.TotalRecords += device.TotalRecords
		response.Summary.MatchedRecords += device.MatchedRecords
		response.Summary.UnmatchedRecords += device.UnmatchedRecords

		var latestSyncAt *string
		if device.LatestSyncAt.Valid {
			at := device.LatestSyncAt.Time.Format(time.RFC3339)
			latestSyncAt = &at
		}
		response.Devices = append(response.Devices, KOReaderDeviceItem{
			Key:              key,
			Username:         device.Username,
			Device:           firstNonEmpty(device.Device, "Unknown device"),
			DeviceID:         device.DeviceID,
			Health:           health,
			TotalRecords:     device.TotalRecords,
			MatchedRecords:   device.MatchedRecords,
			UnmatchedRecords: device.UnmatchedRecords,
			LatestSyncAt:     latestSyncAt,
			LatestDocument:   device.LatestDocument,
			LatestMatchedBy:  device.LatestMatchedBy,
			LatestError:      nonEmpty(device.LatestError),
			MatchMethods:     methodsByDevice[key],
			Suggestion:       koreaderDeviceSuggestion(locale, health, cfg, device.UnmatchedRecords),
		})
	}
	response.Summary.DeviceCount = len(response.Devices)

	for _, conflict := range conflicts {
		item := KOReaderDeviceConflictItem{
			ID:            fmt.Sprintf("%s:%d", conflict.SourceTable, conflict.SourceID),
			SourceTable:   conflict.SourceTable,
			Type:          conflict.Type,
			Severity:      conflict.Severity,
			Username:      conflict.Username,
			Device:        firstNonEmpty(conflict.Device, "Unknown device"),
			DeviceID:      conflict.DeviceID,
			Document:      conflict.Document,
			NormalizedKey: string(ksvc.NormalizeDocumentForMatch(conflict.Document, cfg.KOReader.MatchMode, cfg.KOReader.PathIgnoreExtension)),
			MatchedBy:     conflict.MatchedBy,
			Status:        conflict.Status,
			Message:       conflict.Message,
			Percentage:    conflict.Percentage,
			UpdatedAt:     conflict.UpdatedAt.Format(time.RFC3339),
			Suggestion:    koreaderConflictSuggestion(locale, conflict, cfg),
		}
		if conflict.ProgressID.Valid {
			progressID := conflict.ProgressID.Int64
			item.ProgressID = &progressID
		}
		if conflict.BookID.Valid {
			bookID := conflict.BookID.Int64
			item.BookID = &bookID
		}
		if item.Severity == "error" {
			response.Summary.ErrorConflictCount++
		}
		response.Conflicts = append(response.Conflicts, item)
	}
	response.Summary.ConflictCount = len(response.Conflicts)
	return response, nil
}

func koreaderDeviceKey(username, device, deviceID string) string {
	return strings.TrimSpace(username) + "|" + strings.TrimSpace(device) + "|" + strings.TrimSpace(deviceID)
}

// 以下 KOReader 建议文案 helper 按 locale 生成中/英文本（含 %d 参数的分支用常量格式串按 locale
// 选择，满足 go vet 非常量格式检查）。这些建议随设备诊断/未匹配列表响应直接下发、前端只能原样展示。
func koreaderDeviceSuggestion(locale, health string, cfg config.Config, unmatched int64) string {
	en := locale == "en-US"
	switch health {
	case "error":
		if en {
			return "Recent sync or authentication errors were detected. Check the account Sync Key and the device server address first."
		}
		return "最近存在同步或认证错误，请先检查账号 Sync Key 和设备端服务器地址。"
	case "needs_reconcile":
		if cfg.KOReader.MatchMode == config.KOReaderMatchModeFilePath {
			if en {
				return fmt.Sprintf("This device still has %d unmatched records. Ensure the path KOReader reports matches the local file name within %d parent path levels.", unmatched, config.KOReaderPathMatchDepth)
			}
			return fmt.Sprintf("该设备还有 %d 条未匹配记录，请确认 KOReader 上报路径与本地文件名及向上 %d 层路径一致。", unmatched, config.KOReaderPathMatchDepth)
		}
		if en {
			return fmt.Sprintf("This device still has %d unmatched records. Rebuild the binary hash index and reconcile again.", unmatched)
		}
		return fmt.Sprintf("该设备还有 %d 条未匹配记录，请先重建二进制哈希索引再重关联。", unmatched)
	default:
		if en {
			return "All recent sync records for this device are mapped to local books."
		}
		return "该设备最近同步记录均已映射到本地书籍。"
	}
}

func koreaderConflictSuggestion(locale string, conflict database.KOReaderDeviceConflict, cfg config.Config) string {
	en := locale == "en-US"
	if strings.HasPrefix(conflict.Status, "auth_failed") {
		if en {
			return "Authentication failures usually come from a mismatched username or Sync Key. Re-copy the account's original Sync Key to the device."
		}
		return "认证失败通常由用户名或 Sync Key 不一致导致，请重新复制账号的原始 Sync Key 到设备。"
	}
	if conflict.Type == "unmatched_progress" {
		if cfg.KOReader.MatchMode == config.KOReaderMatchModeFilePath {
			if en {
				return fmt.Sprintf("Path matching is in use. Compare the normalized key with the local file name within %d parent path levels.", config.KOReaderPathMatchDepth)
			}
			return fmt.Sprintf("当前使用路径匹配，请比较归一化键与本地文件名及向上 %d 层路径。", config.KOReaderPathMatchDepth)
		}
		if en {
			return "Binary hash matching is in use. Make sure the KOReader index has been rebuilt for local books."
		}
		return "当前使用二进制哈希匹配，请确认已为本地书籍重建 KOReader 索引。"
	}
	if en {
		return "Review the status code and message, then retry the sync. If it recurs, confirm in the connection center that requests hit the correct path."
	}
	return "查看状态码和消息后重试同步；如果反复出现，可先在连接中心确认请求是否命中正确路径。"
}

// koreaderUnmatchedSuggestion 生成未匹配记录列表项的建议文案（按 locale 选中/英）。
func koreaderUnmatchedSuggestion(locale string, cfg config.Config) string {
	en := locale == "en-US"
	if cfg.KOReader.MatchMode == config.KOReaderMatchModeFilePath {
		if en {
			s := fmt.Sprintf("Ensure the path KOReader reports can map to a local book within the file name and %d parent path levels.", config.KOReaderPathMatchDepth)
			if cfg.KOReader.PathIgnoreExtension {
				s += " The extension is currently ignored."
			}
			return s
		}
		s := fmt.Sprintf("请确认 KOReader 上报路径在文件名及向上 %d 层路径范围内可对应本地书籍。", config.KOReaderPathMatchDepth)
		if cfg.KOReader.PathIgnoreExtension {
			s += " 当前已忽略扩展名。"
		}
		return s
	}
	if en {
		return "Confirm KOReader is currently using binary hash matching, and rebuild the match index first."
	}
	return "请确认 KOReader 当前使用的是二进制哈希匹配，并先重建匹配索引。"
}

// nonEmpty is message without surrounding space, or nil when nothing is left.
func nonEmpty(message string) *string {
	message = strings.TrimSpace(message)
	if message == "" {
		return nil
	}
	return &message
}

func mapKOReaderAccountResponse(account database.KOReaderAccount) KOReaderAccountResponse {
	resp := KOReaderAccountResponse{
		ID:        account.ID,
		Username:  account.Username,
		SyncKey:   account.SyncKey,
		Enabled:   account.Enabled,
		CreatedAt: account.CreatedAt.Format(time.RFC3339),
		UpdatedAt: account.UpdatedAt.Format(time.RFC3339),
	}
	if account.LastUsedAt.Valid {
		value := account.LastUsedAt.Time.Format(time.RFC3339)
		resp.LastUsedAt = &value
	}
	if account.LatestError.Valid {
		resp.LatestError = nonEmpty(account.LatestError.String)
	}
	return resp
}

func (c *administrationHTTP) listKOReaderAccounts(r *http.Request) ([]KOReaderAccountResponse, error) {
	accounts, err := c.koreader.ListAccounts(r.Context())
	if err != nil {
		return nil, err
	}
	result := make([]KOReaderAccountResponse, 0, len(accounts))
	for _, account := range accounts {
		result = append(result, mapKOReaderAccountResponse(account))
	}
	return result, nil
}

// createKOReaderAccount creates a device account owned by the administrator creating it: its
// devices' progress is that administrator's reading.
func (c *administrationHTTP) createKOReaderAccount(r *http.Request, req CreateKOReaderAccountRequest) (KOReaderAccountResponse, error) {
	username := strings.TrimSpace(req.Username)
	if username == "" {
		return KOReaderAccountResponse{}, errKOReaderUsernameRequired
	}
	account, err := c.koreader.CreateAccount(r.Context(), username)
	if errors.Is(err, ksvc.ErrUnauthorized) {
		return KOReaderAccountResponse{}, errKOReaderUsernameRequired
	}
	if err != nil {
		return KOReaderAccountResponse{}, err
	}
	if uid := c.currentUserID(r); uid > 0 {
		if err := c.store.SetKOReaderAccountUser(r.Context(), account.ID, uid); err != nil {
			slog.WarnContext(r.Context(), "Failed to assign KOReader account to creator", "account_id", account.ID, "user_id", uid, "error", err)
		}
	}
	c.recordKOReaderAccountEvent(r, account.Username, "account_created", "KOReader 账号已创建")
	return mapKOReaderAccountResponse(account), nil
}

func (c *administrationHTTP) rotateKOReaderAccountKey(r *http.Request) (KOReaderAccountResponse, error) {
	accountID, err := parseID(r, "accountId")
	if err != nil {
		return KOReaderAccountResponse{}, err
	}
	account, err := c.koreader.RotateAccountKey(r.Context(), accountID)
	if err != nil {
		return KOReaderAccountResponse{}, err
	}
	c.recordKOReaderAccountEvent(r, account.Username, "account_rotated", "KOReader Sync Key 已轮换")
	return mapKOReaderAccountResponse(account), nil
}

func (c *administrationHTTP) toggleKOReaderAccount(r *http.Request, req ToggleKOReaderAccountRequest) (KOReaderAccountResponse, error) {
	accountID, err := parseID(r, "accountId")
	if err != nil {
		return KOReaderAccountResponse{}, err
	}
	account, err := c.koreader.SetAccountEnabled(r.Context(), accountID, req.Enabled)
	if err != nil {
		return KOReaderAccountResponse{}, err
	}
	if account.Enabled {
		c.recordKOReaderAccountEvent(r, account.Username, "account_enabled", "KOReader 账号已启用")
	} else {
		c.recordKOReaderAccountEvent(r, account.Username, "account_disabled", "KOReader 账号已停用")
	}
	return mapKOReaderAccountResponse(account), nil
}

func (c *administrationHTTP) deleteKOReaderAccount(r *http.Request) (KOReaderAccountDeleted, error) {
	accountID, err := parseID(r, "accountId")
	if err != nil {
		return KOReaderAccountDeleted{}, err
	}
	if err := c.koreader.DeleteAccount(r.Context(), accountID); err != nil {
		return KOReaderAccountDeleted{}, err
	}
	return KOReaderAccountDeleted{Message: apiText(requestLocale(r), "koreader.account.deleted")}, nil
}

func (c *administrationHTTP) resetKOReaderProgress(r *http.Request) (KOReaderProgressReset, error) {
	progressID, err := parseID(r, "progressId")
	if err != nil {
		return KOReaderProgressReset{}, err
	}
	record, err := c.koreader.ResetProgress(r.Context(), progressID)
	if err != nil {
		return KOReaderProgressReset{}, err
	}
	return KOReaderProgressReset{
		Message:  apiText(requestLocale(r), "koreader.progress.reset"),
		ID:       record.ID,
		Username: record.Username,
		Document: record.Document,
	}, nil
}

// recordKOReaderAccountEvent notes an administrator's change to a device account in the sync log the
// diagnostics read. A note that cannot be written does not undo the change.
func (c *administrationHTTP) recordKOReaderAccountEvent(r *http.Request, username, status, message string) {
	_ = c.store.CreateKOReaderSyncEvent(r.Context(), database.CreateKOReaderSyncEventParams{
		Direction: "system",
		Username:  username,
		Status:    status,
		Message:   message,
	})
}

func (c *maintenanceHTTP) rebuildKOReaderHashes(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchRebuildBookHashesTask(task.TriggerManual), "koreader.task.index_rebuild_started")
}

func (c *maintenanceHTTP) applyKOReaderMatching(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchRefreshKOReaderMatchingTask(task.TriggerManual), "koreader.task.match_apply_started")
}

func (c *maintenanceHTTP) reconcileKOReaderProgress(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchReconcileKOReaderProgressTask(task.TriggerManual), "koreader.task.reconcile_started")
}

// errKOReaderUsernameRequired refuses a device account without a username.
var errKOReaderUsernameRequired = errors.New("koreader account username required")

// koreaderRefusals answers the KOReader section beyond the shared refusals, which refuse a settings
// save whose If-Match is missing or stale.
var koreaderRefusals = refusalTable{
	{status: http.StatusUnprocessableEntity, code: "config_invalid", message: "config.invalid", detail: localizedDetailOf(koreaderSettingsRejection)},
	{err: errKOReaderUsernameRequired, status: http.StatusUnprocessableEntity, code: "koreader_username_required", message: "koreader.validation.username_required"},
	{err: ksvc.ErrAlreadyConfigured, status: http.StatusConflict, code: "koreader_username_taken", message: "koreader.account.username_taken"},
	{err: ksvc.ErrAccountNotFound, status: http.StatusNotFound, code: "koreader_account_not_found", message: "koreader.account.not_found"},
	{err: ksvc.ErrProgressNotFound, status: http.StatusNotFound, code: "koreader_progress_not_found", message: "koreader.progress.not_found"},
}

// koreaderFieldMessages are the message keys of the KOReader settings fields a save can be refused for.
var koreaderFieldMessages = map[string]string{
	"koreader.base_path":  "koreader.validation.base_path_slash",
	"koreader.match_mode": "koreader.validation.match_mode",
}

// koreaderSettingsRejection is the refused KOReader settings save's validation, its field messages in
// the interface language.
func koreaderSettingsRejection(invalid *configuration.Invalid, locale string) ConfigRejection {
	validation := invalid.Validation
	validation.Issues = append([]config.ValidationIssue(nil), validation.Issues...)
	for i, issue := range validation.Issues {
		if key, ok := koreaderFieldMessages[issue.Field]; ok {
			validation.Issues[i].Message = apiText(locale, key)
		}
	}
	return ConfigRejection{Validation: validation}
}

// koreaderMessages are the texts of the KOReader section: its refusals, the field issues of a refused
// settings save, and what its actions tell the page.
var koreaderMessages = map[string]map[string]string{
	"zh-CN": {
		"koreader.validation.username_required": "用户名不能为空。",
		"koreader.validation.base_path_slash":   "同步路径必须以 / 开头。",
		"koreader.validation.match_mode":        "匹配模式必须是 binary_hash 或 file_path。",
		"koreader.account.username_taken":       "KOReader 用户名已存在",
		"koreader.account.not_found":            "KOReader 账号不存在。",
		"koreader.account.deleted":              "KOReader 账号已删除",
		"koreader.progress.not_found":           "这条 KOReader 进度记录不存在。",
		"koreader.progress.reset":               "KOReader 进度记录已重置",
		"koreader.task.index_rebuild_started":   "KOReader 索引重建已启动",
		"koreader.task.match_apply_started":     "KOReader 匹配规则应用任务已启动",
		"koreader.task.reconcile_started":       "未匹配同步记录重关联已启动",
	},
	"en-US": {
		"koreader.validation.username_required": "Username cannot be empty.",
		"koreader.validation.base_path_slash":   "The sync path must start with /.",
		"koreader.validation.match_mode":        "Match mode must be binary_hash or file_path.",
		"koreader.account.username_taken":       "KOReader username already exists",
		"koreader.account.not_found":            "KOReader account not found.",
		"koreader.account.deleted":              "KOReader account deleted",
		"koreader.progress.not_found":           "KOReader progress record not found.",
		"koreader.progress.reset":               "KOReader progress record reset",
		"koreader.task.index_rebuild_started":   "KOReader index rebuild started",
		"koreader.task.match_apply_started":     "KOReader match-rule apply task started",
		"koreader.task.reconcile_started":       "Reconcile of unmatched sync records started",
	},
}
