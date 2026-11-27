/**
 * 复制失败时给用户看的词条。浏览器只在安全上下文（HTTPS 或 localhost）里提供剪贴板，
 * 局域网 HTTP 访问时失败原因是确定的，就直接说出来；其余失败原因不确定，用调用方自己的失败词条。
 *
 * 调用处把 `navigator.clipboard.writeText` 整个写在 try 里：非安全上下文里 `navigator.clipboard`
 * 不存在，访问它抛的错同样要落到失败分支，用 `?.` 跳过会让按钮点了没反应。不用
 * `document.execCommand('copy')` 兜底。
 */
export function copyFailureKey(fallbackKey: string): string {
  return window.isSecureContext ? fallbackKey : 'common.copyRequiresSecureContext';
}
