import { useCallback, useEffect, useState } from 'react';
import { localeHeaders, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { LibraryRefreshScopes } from '../../session/ApplicationSessionProvider';

export interface InsightPanelOptions {
  /** refresh 是这块面板关心的刷新作用域，一个或几个；命中时静默重取，期间照旧显示上一份数字。不给就不跟随刷新。 */
  refresh?: LibraryRefreshScopes;
  /** enabled 为 false 时不取，在飞的那次也作废。 */
  enabled?: boolean;
}

// Dashboard/Stats panels refresh independently. A different URL never borrows
// the previous period's values; identity is owned by each page's keyed boundary.
export function useInsightPanel<T>(url: string, { refresh, enabled = true }: InsightPanelOptions = {}) {
  const [result, setResult] = useState<{ url: string; data?: T; failed: boolean; pending: boolean }>({ url, failed: false, pending: true });
  const request = useLatestRequest(refresh && { refresh, onRefresh: () => load() });
  const load = useCallback(() => {
    if (!enabled) {
      request.invalidate();
      return;
    }
    setResult(previous => ({ url, data: previous.url === url ? previous.data : undefined, failed: false, pending: true }));
    void request.run(async (signal) => {
      const response = await fetch(url, { headers: localeHeaders(), signal });
      await throwIfNotOk(response);
      return (await response.json()) as T;
    }, {
      onSuccess: (data) => setResult({ url, data, failed: false, pending: false }),
      onError: () => setResult(previous => ({ ...previous, failed: true, pending: false })),
    });
  }, [request, url, enabled]);
  useEffect(() => { load(); }, [load]);
  const current = result.url === url ? result : { data: undefined, failed: false, pending: true };
  return { ...current, enabled, retry: load };
}
