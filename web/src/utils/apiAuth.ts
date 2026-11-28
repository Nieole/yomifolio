/**
 * 本文件是多用户 Cookie 会话鉴权的前端支撑层。会话令牌由后端以 HttpOnly Cookie 下发，
 * 前端不可读；改写类请求（POST/PUT/PATCH/DELETE）需在 X-CSRF-Token 头回传登录时拿到的 CSRF 令牌。
 * CSRF 令牌仅存内存，由 AuthProvider 更新，请求经 api/http 的 csrfHeaders() 带上。
 * 维护要点：Cookie 同源自动携带，EventSource/<img>/下载这类无法自定义请求头的场景同样靠 Cookie。
 */

// csrfToken 仅存内存：随登录 / 状态查询更新，页面刷新后由 AuthProvider 重新拉取。
let csrfToken = '';

export function setCsrfToken(token: string | undefined | null): void {
  csrfToken = token?.trim() ?? '';
}

export function getCsrfToken(): string {
  return csrfToken;
}
