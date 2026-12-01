import { useEffect, useState } from 'react';
import { csrfHeaders, errorBody, errorCode, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';

interface LibraryTarget { id: string | number; name: string }
interface Conflict {
  run_id?: number;
  library_ids?: number[];
  library_id?: number;
  scope?: string;
  status?: string;
  reason?: string;
}
interface DeleteResponse { deleted?: boolean; status?: string; warnings?: string[] }
// DeleteFailure 是删除被拒时的错误体：已提交的删除、冲突与取消明细都在里面。
interface DeleteFailure extends DeleteResponse { conflicts?: Conflict[]; cancellation_requested?: number[]; exited_runs?: number[]; cancellation_failed?: number[]; drain_timed_out?: boolean }

async function deleteLibrary(id: string | number): Promise<DeleteResponse> {
  const res = await fetch(`/api/libraries/${id}`, {
    method: 'DELETE',
    headers: { ...localeHeaders(), ...csrfHeaders() },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as DeleteResponse;
}

export function DeleteLibraryDialog({ library, onClose, onDeleted }: {
  library: LibraryTarget | null;
  onClose: () => void;
  onDeleted: (library: LibraryTarget, warnings: string[]) => void;
}) {
  const { t } = useI18n();
  const request = useLatestRequest();
  const [deleting, setDeleting] = useState(false);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [failure, setFailure] = useState('');
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [cancellation, setCancellation] = useState<DeleteFailure>({});
  useEffect(() => {
    setDeleting(false);
    setConflicts([]);
    setFailure('');
    setRestoreFailed(false);
    setCancellation({});
    return () => request.invalidate();
  }, [library?.id, request]);

  const confirm = () => {
    if (!library) return;
    setDeleting(true);
    setFailure('');
    setConflicts([]);
    setRestoreFailed(false);
    setCancellation({});
    // 删除是写请求，不接原语的 signal：换了目标或关掉弹窗只丢弃迟到的结果，已经发出的删除照常走完。
    void request.run(() => deleteLibrary(library.id), {
      onSuccess: response => {
        if (response.deleted || response.status === 'deleted') onDeleted(library, response.warnings ?? []);
        else setFailure('layout.toast.deleteFailed');
      },
      onError: error => {
        const data = errorBody<DeleteFailure>(error);
        if (data?.deleted) { onDeleted(library, data.warnings ?? []); return; }
        const code = errorCode(error);
        setFailure(data?.drain_timed_out ? 'libraryDelete.timedOut' : code === 'library_busy' ? 'libraryDelete.busy' : code === 'library_delete_cancelled' ? 'libraryDelete.cancelled' : 'layout.toast.deleteFailed');
        setCancellation(data ?? {});
        setConflicts(Array.isArray(data?.conflicts) ? data.conflicts : []);
        setRestoreFailed(data?.warnings?.includes('watcher_restore_failed') ?? false);
      },
      onSettled: () => setDeleting(false),
    });
  };
  const conflictText = (conflict: Conflict) => {
    if (conflict.reason === 'wait_for_reads') return t('libraryDelete.readers');
    if (conflict.reason === 'exclusive_access') return t('libraryDelete.reserved');
    if (conflict.reason === 'wait_for_exit') return t('libraryDelete.finishing', { id: conflict.run_id ?? '' });
    const shared = conflict.library_ids?.some(id => id !== Number(library?.id));
    if (shared) return t('libraryDelete.sharedWork', { id: conflict.run_id ?? '' });
    if (conflict.scope === 'system') return t('libraryDelete.systemWork', { id: conflict.run_id ?? '' });
    return t(conflict.status === 'queued' ? 'libraryDelete.queuedWork' : 'libraryDelete.localWork', { id: conflict.run_id ?? '' });
  };
  return <ConfirmDialog open={library !== null} onClose={onClose} onConfirm={confirm} loading={deleting}
    title={t('layout.libraryActions.confirmDeleteTitle')}
    description={t('layout.libraryActions.confirmDeleteDescription', { name: library?.name ?? '' })}
    confirmLabel={t('layout.libraryActions.confirmDelete')} tone="danger">
    {failure && <div role="alert" className="text-sm text-amber-200">
      <p>{t(failure)}</p>
      {(cancellation.cancellation_requested ?? []).map(id => <p key={`requested:${id}`}>{t('libraryDelete.cancellationRequested', { id })}</p>)}
      {(cancellation.exited_runs ?? []).map(id => <p key={`exited:${id}`}>{t('libraryDelete.exited', { id })}</p>)}
      {(cancellation.cancellation_failed ?? []).map(id => <p key={`failed:${id}`}>{t('libraryDelete.cancellationFailed', { id })}</p>)}
      {!!cancellation.cancellation_requested?.length && <p>{t('libraryDelete.notRestarted')}</p>}
      {conflicts.length > 0 && <ul className="mt-2 list-disc pl-4">{conflicts.map((conflict, index) => <li key={`${conflict.run_id ?? 0}:${index}`}>{conflictText(conflict)}</li>)}</ul>}
      {restoreFailed && <p className="mt-2">{t('libraryDelete.restoreFailed')}</p>}
    </div>}
  </ConfirmDialog>;
}
