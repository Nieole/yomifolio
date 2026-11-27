/**
 * randomId 返回一个 UUID v4 字符串，用作发给后端的请求键与事实标识。
 * 局域网明文 HTTP 不是安全上下文，浏览器不提供 `crypto.randomUUID`；此时改用在任何上下文都可用的
 * `crypto.getRandomValues` 按 RFC 9562 拼出同样格式的 v4 UUID。
 */
export function randomId(): string {
  const { crypto } = globalThis;
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10xx
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
