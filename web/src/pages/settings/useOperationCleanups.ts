import { useCallback, useEffect, useRef, useState } from 'react';
import { REQUEST_TIMEOUT_MS, csrfHeaders, getApiErrorMessage, localeHeaders, throwIfNotOk } from '../../api/http';
import type { CleanupResult, Operation } from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { randomId } from '../../utils/randomId';

// The durable cleaned_by link, not a browser cache, is the recovery boundary.
export function useOperationCleanups(rows: Operation[], failedMessage: string) {
  const [results, setResults] = useState<Record<string, CleanupResult>>({});
  const [error, setError] = useState('');
  const known = useRef(new Set<string>());
  const keys = useRef(new Map<string, string>());
  const [refresh, setRefresh] = useState(0);
  const lookups = useLatestRequest();
  useEffect(() => {
    // 新一轮查找取代上一轮：上一轮迟到的结果不再落地。同一轮里各条各自成败、各自落地。
    lookups.invalidate();
    const ids = [...new Set(rows.flatMap((row) => row.cleaned_by ? [row.cleaned_by] : []))];
    for (const id of ids.filter((cleanup) => !known.current.has(cleanup))) {
      void lookups.follow(async (signal) => {
        const res = await fetch(`/api/mcp/cleanups/${encodeURIComponent(id)}`, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as CleanupResult;
      }, {
        onSuccess: (data) => { known.current.add(id); setResults((old) => ({ ...old, [id]: data })); },
        onError: (err) => setError(getApiErrorMessage(err, failedMessage)),
      });
    }
  }, [rows, failedMessage, refresh, lookups]);
  const clean = useCallback(async (row: Operation) => {
    const result = row.cleaned_by ? results[row.cleaned_by] : undefined;
    // An isolated operation must NEVER allocate a new identity, even if lookup failed.
    const key = row.cleaned_by ? result?.retry_request_key : keys.current.get(row.id) ?? randomId();
    if (!key || (row.cleaned_by && (result?.outcome !== 'pending' || result.operation_id !== row.id))) throw new Error(failedMessage);
    keys.current.set(row.id, key);
    const res = await fetch(`/api/mcp/operations/${row.id}/cleanup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
      body: JSON.stringify({ request_key: key }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    await throwIfNotOk(res);
    const data = (await res.json()) as CleanupResult;
    known.current.add(data.id);
    setResults((old) => ({ ...old, [data.id]: data }));
    return data;
  }, [results, failedMessage]);
  return { results, error, clean, reload: () => { known.current.clear(); setError(''); setRefresh((old) => old + 1); } };
}
