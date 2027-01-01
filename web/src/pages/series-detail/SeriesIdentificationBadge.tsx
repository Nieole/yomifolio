import { useCallback, useEffect, useState } from 'react';
import { sendJSON } from '../../api/http';
import type { SeriesIdentification } from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';

export function SeriesIdentificationBadge({ seriesId, onOpen }: { seriesId: number; onOpen: () => void }) {
  const { t } = useI18n();
  const [status, setStatus] = useState('');
  const request = useLatestRequest({ refresh: { seriesId: String(seriesId) }, onRefresh: () => { void load(); } });
  const load = useCallback(() => request.run(
    signal => sendJSON<SeriesIdentification>('GET', `/api/identification/series/${seriesId}`, { signal }),
    { onSuccess: result => setStatus(result.status), onError: () => setStatus('') },
  ), [request, seriesId]);

  useEffect(() => { void load(); }, [load]);

  const warning = ['needs_recheck', 'awaiting_owner', 'not_found'].includes(status);
  return (
    <button className={`rounded-lg bg-white/5 px-3 py-2 text-xs hover:bg-white/10 ${warning ? 'text-amber-300' : 'text-gray-300'}`} onClick={onOpen}>
      {t('series.identification.statusLabel')} {status && t('series.identification.status.' + status)}
    </button>
  );
}
