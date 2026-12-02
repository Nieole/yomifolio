package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"yomifolio/internal/database"
	ksvc "yomifolio/internal/koreader"

	"github.com/go-chi/chi/v5"
)

// KOReaderRegisterRequest 是 kosync POST /users/create 的请求体；password 为用户密钥的 md5 十六进制串。
type KOReaderRegisterRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (c *administrationHTTP) SetupKOReaderRoutes(r chi.Router) {
	basePath := c.currentConfig().KOReader.BasePath
	if strings.TrimSpace(basePath) == "" {
		basePath = "/koreader"
	}
	r.Route(basePath, func(r chi.Router) {
		r.Get("/healthcheck", c.koreaderHealthcheck)
		r.Get("/healthstatus", c.koreaderHealthcheck)
		r.Get("/robots.txt", c.koreaderRobots)
		r.Post("/users/create", c.koreaderRegister)
		r.Get("/users/auth", c.koreaderAuth)
		r.Put("/syncs/progress", c.koreaderUpdateProgress)
		r.Get("/syncs/progress/{document}", c.koreaderGetProgress)
	})
}

func (c *administrationHTTP) koreaderHealthcheck(w http.ResponseWriter, r *http.Request) {
	writeKOReaderJSON(w, r, http.StatusOK, map[string]string{"state": "OK"})
}

func (c *administrationHTTP) koreaderRobots(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("User-agent: *\nDisallow: /\n"))
}

func (c *administrationHTTP) koreaderRegister(w http.ResponseWriter, r *http.Request) {
	cfg := c.currentConfig()
	if !cfg.KOReader.Enabled {
		jsonError(w, http.StatusServiceUnavailable, "KOReader sync is disabled")
		return
	}
	if !cfg.KOReader.AllowRegistration {
		writeKOReaderJSON(w, r, http.StatusForbidden, map[string]interface{}{
			"code":    http.StatusForbidden,
			"message": "Registration is disabled. Create KOReader accounts from the admin UI.",
		})
		return
	}

	var req KOReaderRegisterRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeKOReaderJSON(w, r, http.StatusBadRequest, map[string]interface{}{
			"code":    http.StatusBadRequest,
			"message": "Invalid request",
		})
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	req.Password = strings.TrimSpace(req.Password)

	account, err := c.koreader.RegisterDevice(r.Context(), req.Username, req.Password)
	if err != nil {
		switch {
		case errors.Is(err, ksvc.ErrAlreadyConfigured):
			writeKOReaderJSON(w, r, http.StatusPaymentRequired, map[string]interface{}{
				"code":    http.StatusPaymentRequired,
				"message": "Username is already registered.",
			})
		case errors.Is(err, ksvc.ErrUnauthorized):
			writeKOReaderJSON(w, r, http.StatusBadRequest, map[string]interface{}{
				"code":    http.StatusBadRequest,
				"message": "Invalid request",
			})
		default:
			slog.Error("KOReader self-registration failed", "username", req.Username, "error", err)
			writeKOReaderJSON(w, r, http.StatusInternalServerError, map[string]interface{}{
				"code":    http.StatusInternalServerError,
				"message": "Unknown server error",
			})
		}
		return
	}

	_ = c.store.CreateKOReaderSyncEvent(r.Context(), database.CreateKOReaderSyncEventParams{
		Direction: "system",
		Username:  account.Username,
		Status:    "account_created",
		Message:   "KOReader 设备自助注册创建账号",
	})
	slog.Info("KOReader self-registration succeeded",
		"username", account.Username,
		"client_ip", c.clientIP(r),
	)
	writeKOReaderJSON(w, r, http.StatusCreated, map[string]string{"username": account.Username})
}

func (c *administrationHTTP) koreaderAuth(w http.ResponseWriter, r *http.Request) {
	if !c.currentConfig().KOReader.Enabled {
		slog.Warn("KOReader auth request rejected: service disabled",
			"username", strings.TrimSpace(r.Header.Get("x-auth-user")),
			"client_ip", c.clientIP(r),
			"user_agent", r.UserAgent(),
		)
		jsonError(w, http.StatusServiceUnavailable, "KOReader sync is disabled")
		return
	}
	creds := readKOReaderCredentials(r)
	slog.Info("KOReader auth request received",
		"username", creds.Username,
		"client_key_prefix", authKeyPreview(creds.Key),
		"client_ip", c.clientIP(r),
		"user_agent", r.UserAgent(),
		"accept", r.Header.Get("Accept"),
	)
	_, err := c.koreader.Authenticate(r.Context(), creds)
	if err != nil {
		c.logKOReaderAuthFailure(r.Context(), creds, "", err)
		writeKOReaderAuthError(w, r, err)
		return
	}
	writeKOReaderJSON(w, r, http.StatusOK, map[string]string{"state": "OK", "authorized": "OK"})
}

func (c *administrationHTTP) koreaderUpdateProgress(w http.ResponseWriter, r *http.Request) {
	if !c.currentConfig().KOReader.Enabled {
		slog.Warn("KOReader progress push rejected: service disabled",
			"username", strings.TrimSpace(r.Header.Get("x-auth-user")),
			"client_ip", c.clientIP(r),
			"user_agent", r.UserAgent(),
		)
		jsonError(w, http.StatusServiceUnavailable, "KOReader sync is disabled")
		return
	}
	var payload ksvc.ProgressPayload
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid request")
		return
	}

	creds := readKOReaderCredentials(r)
	slog.Info("KOReader progress push request received",
		"username", creds.Username,
		"client_key_prefix", authKeyPreview(creds.Key),
		"document", strings.TrimSpace(payload.Document),
		"device", strings.TrimSpace(payload.Device),
		"device_id", strings.TrimSpace(payload.DeviceID),
		"client_ip", c.clientIP(r),
	)
	result, err := c.koreader.SaveProgress(r.Context(), creds, payload)
	if err != nil {
		c.logKOReaderAuthFailure(r.Context(), creds, payload.Document, err)
		writeKOReaderAuthError(w, r, err)
		return
	}
	writeKOReaderJSON(w, r, http.StatusOK, map[string]interface{}{
		"state":     "OK",
		"document":  result.Record.Document,
		"timestamp": result.Record.Timestamp,
	})
}

func (c *administrationHTTP) koreaderGetProgress(w http.ResponseWriter, r *http.Request) {
	if !c.currentConfig().KOReader.Enabled {
		slog.Warn("KOReader progress pull rejected: service disabled",
			"username", strings.TrimSpace(r.Header.Get("x-auth-user")),
			"document", chi.URLParam(r, "document"),
			"client_ip", c.clientIP(r),
			"user_agent", r.UserAgent(),
		)
		jsonError(w, http.StatusServiceUnavailable, "KOReader sync is disabled")
		return
	}
	creds := readKOReaderCredentials(r)
	document := chi.URLParam(r, "document")
	slog.Info("KOReader progress pull request received",
		"username", creds.Username,
		"client_key_prefix", authKeyPreview(creds.Key),
		"document", document,
		"client_ip", c.clientIP(r),
		"user_agent", r.UserAgent(),
	)
	record, err := c.koreader.GetProgress(r.Context(), creds, document)
	if err != nil {
		switch {
		case errors.Is(err, ksvc.ErrProgressNotFound):
			writeKOReaderJSON(w, r, http.StatusNotFound, map[string]string{"message": "Not found"})
		case errors.Is(err, ksvc.ErrForbidden), errors.Is(err, ksvc.ErrUnauthorized), errors.Is(err, ksvc.ErrPasswordChangeRequired):
			c.logKOReaderAuthFailure(r.Context(), creds, document, err)
			writeKOReaderAuthError(w, r, err)
		default:
			writeKOReaderJSON(w, r, http.StatusInternalServerError, map[string]string{"message": "Unknown server error"})
		}
		return
	}
	writeKOReaderJSON(w, r, http.StatusOK, map[string]interface{}{
		"state":      "OK",
		"username":   record.Username,
		"document":   record.Document,
		"progress":   record.Progress,
		"percentage": record.Percentage,
		"device":     record.Device,
		"device_id":  record.DeviceID,
		"timestamp":  record.Timestamp,
	})
}

func readKOReaderCredentials(r *http.Request) ksvc.Credentials {
	return ksvc.Credentials{
		Username: strings.TrimSpace(r.Header.Get("x-auth-user")),
		Key:      strings.TrimSpace(r.Header.Get("x-auth-key")),
	}
}

func writeKOReaderJSON(w http.ResponseWriter, r *http.Request, status int, data interface{}) {
	contentType := "application/json"
	if r != nil && strings.Contains(strings.ToLower(r.Header.Get("Accept")), "application/vnd.koreader.v1+json") {
		contentType = "application/vnd.koreader.v1+json"
	}
	w.Header().Set("Content-Type", contentType)
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeKOReaderAuthError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ksvc.ErrPasswordChangeRequired):
		// kosync 没有「换个凭据重试」的语义，401 只会让设备反复重试；403 + 一句可照做的
		// message 是这条拒绝在设备侧仅有的解释通道。
		writeKOReaderJSON(w, r, http.StatusForbidden, map[string]string{
			"message": "Change your initial password in the web UI before syncing",
		})
	case errors.Is(err, ksvc.ErrUnauthorized):
		writeKOReaderJSON(w, r, http.StatusUnauthorized, map[string]string{"message": "Unauthorized"})
	case errors.Is(err, ksvc.ErrForbidden):
		writeKOReaderJSON(w, r, http.StatusForbidden, map[string]string{"message": "Forbidden"})
	default:
		writeKOReaderJSON(w, r, http.StatusInternalServerError, map[string]string{"message": "Unknown server error"})
	}
}

func (c *administrationHTTP) logKOReaderAuthFailure(ctx context.Context, creds ksvc.Credentials, document string, err error) {
	var status, message string
	switch {
	case errors.Is(err, ksvc.ErrForbidden):
		status = "auth_failed_forbidden"
		message = "Forbidden"
	case errors.Is(err, ksvc.ErrUnauthorized):
		status = "auth_failed_invalid_key"
		message = "Unauthorized"
	case errors.Is(err, ksvc.ErrPasswordChangeRequired):
		// 设备侧只看得到一个 403，管理员这边必须能查到原因，否则表现就是「某台设备忽然不同步了」。
		status = "auth_failed_password_change_required"
		message = "该账户绑定的站点账号尚未完成首登改密，其同步已暂停"
	default:
		return
	}
	_ = c.store.CreateKOReaderSyncEvent(ctx, database.CreateKOReaderSyncEventParams{
		Direction: "auth",
		Username:  strings.TrimSpace(creds.Username),
		Document:  strings.TrimSpace(document),
		Status:    status,
		Message:   message,
	})
	slog.Warn("KOReader auth-related request failed",
		"username", strings.TrimSpace(creds.Username),
		"document", strings.TrimSpace(document),
		"status", status,
		"message", message,
		"client_key_prefix", authKeyPreview(creds.Key),
	)
}

func authKeyPreview(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if value == "" {
		return "<empty>"
	}
	if len(value) <= 8 {
		return value
	}
	return value[:8]
}
