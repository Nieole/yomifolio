import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LibraryView, RunSnapshot } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { ModalShell } from '../../components/ui/ModalShell';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { hasPartialFailure } from '../../utils/runStatus';

export function ScanHistory({ library, close }: { library: LibraryView; close: () => void }) {
  const { t, formatDateTime } = useI18n();
  const [reason, setReason] = useState('');
  const [runs, setRuns] = useState<RunSnapshot[] | null>();
  const request = useLatestRequest();
  const load = useCallback(() => {
    setRuns(undefined);
    void request.run(signal => sendJSON<RunSnapshot[] | null>('GET', '/api/system/tasks', {
      query: { type: 'scan_library', scope: 'library', scope_id: library.id, limit: 20 }, signal,
    }), { onSuccess: rows => setRuns(rows ?? []), onError: err => { setReason(getApiErrorMessage(err, '')); setRuns(null); } });
  }, [request, library.id]);
  useEffect(load, [load]);

  return <ModalShell open wrapTitle onClose={close} title={t('layout.libraryActions.scans') + ' · ' + library.name}
    description={t('layout.libraryActions.recentScans')}>
    {runs === undefined && <p role="status">{t('common.loading')}</p>}
    {runs === null && <p role="alert">{reason || t('settings.maintenance.taskCenterLoadFailed')}{' '}
      <button className="text-komgaPrimary" onClick={load}>{t('common.retry')}</button>
    </p>}
    {runs?.length === 0 && <p>{t('layout.libraryActions.noScans')}</p>}
    {runs?.map(run => (
      <Link key={run.run_id} className="flex flex-wrap gap-3 p-3 hover:bg-gray-800 rounded-lg text-gray-200"
        to={'/ops?tab=tasks&run_id=' + run.run_id} onClick={close}>
        <span className="text-komgaPrimary">#{run.run_id}</span>
        {run.started_at && formatDateTime(run.started_at)}
        <span className="ml-auto">{hasPartialFailure(run) ? t('logs.task.partial') : t('logs.runStatus.' + run.status)}</span>
      </Link>
    ))}
  </ModalShell>;
}
