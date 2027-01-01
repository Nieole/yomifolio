import { sendJSON } from '../../api/http';
import type { SeriesMaintenanceRequest, SeriesMaintenanceResult } from '../../api/generated';
import { useLatestRequest, type LatestRequestHandlers } from '../../hooks/useLatestRequest';
import { CATALOG_CHANGED } from '../../session/refreshHits';

export function useBulkSeriesEdit(scope: string) {
  const request = useLatestRequest({ scope });
  return (body: SeriesMaintenanceRequest, handlers: LatestRequestHandlers<SeriesMaintenanceResult>) => {
    const load = (signal: AbortSignal) => sendJSON<SeriesMaintenanceResult>('POST', '/api/series/bulk-edit/selection', {
      query: { libraryId: scope }, body, signal,
    });
    if (!body.execute) return request.run(load, handlers);
    return request.write(load, { ...handlers, invalidates: result => result.saved.length ? CATALOG_CHANGED : null });
  };
}
