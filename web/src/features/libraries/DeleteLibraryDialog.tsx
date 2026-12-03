import { useEffect, useState } from 'react';
import type { LibraryDeletion } from '../../api/generated';
import { csrfHeaders, getApiErrorMessage, localeHeaders, refusalDetail, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { LibraryConflictList } from './LibraryConflictList';

interface LibraryTarget { id: number; name: string }
// DeleteFailure 是一次没删成的删除：后端按界面语言给出的说明，和它取消、等待与占用的事实。
interface DeleteFailure { message: string; facts?: LibraryDeletion }

async function deleteLibrary(id: number): Promise<LibraryDeletion> {
  const res = await fetch(`/api/libraries/${id}`, {
    method: 'DELETE',
    headers: { ...localeHeaders(), ...csrfHeaders() },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as LibraryDeletion;
}

// deletionFacts 读出带着删除事实的那几种拒绝的详情。
function deletionFacts(error: unknown): LibraryDeletion | undefined {
  return refusalDetail(error, 'library_busy') ?? refusalDetail(error, 'library_delete_cancelled') ?? refusalDetail(error, 'library_delete_failed');
}

export function DeleteLibraryDialog({ library, onClose, onDeleted }: {
  library: LibraryTarget | null;
  onClose: () => void;
  onDeleted: (library: LibraryTarget, warnings: string[]) => void;
}) {
  const { t } = useI18n();
  const request = useLatestRequest();
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState<DeleteFailure | null>(null);
  useEffect(() => {
    setDeleting(false);
    setFailure(null);
    return () => request.invalidate();
  }, [library?.id, request]);

  const confirm = () => {
    if (!library) return;
    setDeleting(true);
    setFailure(null);
    // 删除是写请求，不接原语的 signal：换了目标或关掉弹窗只丢弃迟到的结果，已经发出的删除照常走完。
    void request.run(() => deleteLibrary(library.id), {
      onSuccess: response => onDeleted(library, response.warnings ?? []),
      onError: error => {
        const facts = deletionFacts(error);
        if (facts?.deleted) { onDeleted(library, facts.warnings ?? []); return; }
        setFailure({ message: getApiErrorMessage(error, t('layout.toast.deleteFailed')), facts });
      },
      onSettled: () => setDeleting(false),
    });
  };
  const facts = failure?.facts;
  return <ConfirmDialog open={library !== null} onClose={onClose} onConfirm={confirm} loading={deleting}
    title={t('layout.libraryActions.confirmDeleteTitle')}
    description={t('layout.libraryActions.confirmDeleteDescription', { name: library?.name ?? '' })}
    confirmLabel={t('layout.libraryActions.confirmDelete')} tone="danger">
    {failure && <div role="alert" className="text-sm text-amber-200">
      <p>{failure.message}</p>
      {facts?.drain_timed_out && <p>{t('libraryDelete.timedOut')}</p>}
      {(facts?.cancellation_requested ?? []).map(id => <p key={`requested:${id}`}>{t('libraryDelete.cancellationRequested', { id })}</p>)}
      {(facts?.exited_runs ?? []).map(id => <p key={`exited:${id}`}>{t('libraryDelete.exited', { id })}</p>)}
      {(facts?.cancellation_failed ?? []).map(id => <p key={`failed:${id}`}>{t('libraryDelete.cancellationFailed', { id })}</p>)}
      {!!facts?.cancellation_requested?.length && <p>{t('libraryDelete.notRestarted')}</p>}
      {library && <LibraryConflictList conflicts={facts?.conflicts ?? []} libraryId={library.id} use="delete" />}
      {facts?.warnings?.includes('watcher_restore_failed') && <p className="mt-2">{t('libraryDelete.restoreFailed')}</p>}
    </div>}
  </ConfirmDialog>;
}
