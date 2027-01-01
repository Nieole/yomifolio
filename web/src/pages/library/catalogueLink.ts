// Reject malformed links before creating the page's request scope.
export function validCatalogueLink(params: URLSearchParams, folders: boolean) {
  function number(key: string, min: number, max: number) {
    const raw = params.get(key);
    if (raw === null) return true;
    const n = Number(raw);
    return /^\d+$/.test(raw) && Number.isSafeInteger(n) && n >= min && n <= max;
  }
  if (!number('page', 1, 100000)) return false;
  if (folders) {
    const path = params.get('folder');
    // ValidFolder rejects a colon at UTF-8 byte index 1, so the first character must be ASCII.
    if (path && path.charCodeAt(0) < 128 && path[1] === ':') return false;
    if (path && (/[\\\0]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..'))) return false;
    return !params.has('locateSeries') || (!path && number('page', 1, 1) && number('locateSeries', 1, Number.MAX_SAFE_INTEGER));
  }
  if (!number('size', 1, 200) || !['asc', 'desc'].includes(params.get('dir') ?? 'asc')) return false;
  const metric = params.get('metric');
  if (metric === 'touched' || metric === 'completed') {
    return params.has('year') && number('year', 1, 9999) && number('month', 0, 12);
  }
  return [null, 'started', 'unread'].includes(metric) && !params.has('year') && !params.has('month');
}
