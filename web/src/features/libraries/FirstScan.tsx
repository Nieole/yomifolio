import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LibraryRunStart, LibrarySaveResult, RunSnapshot } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { hasPartialFailure, isLiveRunStatus } from '../../utils/runStatus';

interface Props {
  library: LibrarySaveResult;
  refreshFailed: boolean;
  refresh: () => void;
  close: () => void;
  add: () => void;
}

const action = 'inline-flex items-center min-h-10 rounded-lg bg-gray-800 px-3 text-white hover:bg-gray-700';

export function FirstScan({ library, refreshFailed, refresh, close, add }: Props) {
  const { t } = useI18n();
  const panel = useRef<HTMLElement>(null);
  const request = useLatestRequest();
  const [scan, setScan] = useState(library.initial_scan);
  const [starting, setStarting] = useState(false);
  const [failure, setFailure] = useState('');
  const runID = scan?.run_id;

  useEffect(() => { panel.current?.focus(); }, []);

  function start() {
    if (starting) return;
    setStarting(true);
    setFailure('');
    void request.write(signal => sendJSON<LibraryRunStart>('POST', `/api/libraries/${library.id}/scan`, { signal }), {
      onSuccess: result => setScan({ admitted: true, run_id: result.run_id }),
      onError: error => setFailure(getApiErrorMessage(error, t('firstScan.startError'))),
      onSettled: () => setStarting(false),
    });
  }

  return (
    <section ref={panel} tabIndex={-1} className="m-4 space-y-3 rounded-2xl border border-gray-700 bg-komgaSurface p-5 text-sm text-gray-200">
      <h2 className="break-all text-lg font-semibold text-white">{t('firstScan.saved', { name: library.name })}</h2>
      {refreshFailed && <p role="alert">{t('librarySave.refreshFailed')} <button className={action} onClick={refresh}>{t('common.retry')}</button></p>}
      {scan?.admitted === false ? (
        <>
          <p role="status">{t('firstScan.notStarted')}</p>
          {failure && <p role="alert">{failure}</p>}
          <button className={action} disabled={starting} onClick={start}>{t('firstScan.start')}</button>
        </>
      ) : runID && runID > 0 ? <Progress id={runID} /> : <p>{t('firstScan.unknown')}</p>}
      <div className="flex flex-wrap gap-2">
        <Link className={action} to={`/library/${library.id}`}>{t('firstScan.open')}</Link>
        <button className={action} onClick={add}>{t('firstScan.add')}</button>
        <button className={action} onClick={close}>{t('common.close')}</button>
      </div>
    </section>
  );
}

function Progress({ id }: { id: number }) {
  const { t } = useI18n();
  const request = useLatestRequest();
  const [run, setRun] = useState<RunSnapshot>();
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (failed) return;
    let timer: number;
    function load() {
      void request.run(signal => sendJSON<RunSnapshot>('GET', `/api/system/runs/${id}`, { signal }), {
        onSuccess: result => {
          if (result.run_id !== id) { setFailed(true); return; }
          setRun(result);
          if (isLiveRunStatus(result.status)) timer = window.setTimeout(load, 2000);
        },
        onError: err => { setReason(getApiErrorMessage(err, '')); setFailed(true); },
      });
    }
    load();
    return () => window.clearTimeout(timer);
  }, [request, id, failed]);

  const failures = run?.metrics?.failed_archives ?? 0;
  const hasFailures = failures > 0 && (run?.status === 'completed' || run?.status === 'failed');
  const partial = run && hasPartialFailure(run);
  const status = hasFailures ? 'failed' : run?.status;
  return (
    <>
      {failed ? <p role="alert">{reason && <span>{reason} </span>}{t('firstScan.unknown')} <button className={action} onClick={() => { setReason(''); setFailed(false); }}>{t('common.retry')}</button></p> :
        <p role="status">
          {partial ? t('firstScan.partial') : status ? t('firstScan.status', { status: t(`logs.runStatus.${status}`) }) : t('common.loading')}
          {run && run.total > 0 && ` · ${run.current} / ${run.total}`}
          {run?.phase === 'discovering' && !run.total && ` · ${t('settings.maintenance.taskMetric.discovered_archives')} ${run.current}`}
        </p>}
      <Link className="inline-block py-2 text-komgaPrimary underline" to={`/ops?tab=tasks&run_id=${id}`}>{t('firstScan.details')}</Link>
    </>
  );
}
