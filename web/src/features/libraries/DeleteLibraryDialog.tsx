import { useEffect, useState } from 'react';
import type { LibraryDeletion } from '../../api/generated';
import { getApiErrorMessage, refusalDetail, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { LIBRARIES_CHANGED } from './constants';
import { LibraryConflictList } from './LibraryConflictList';

interface LibraryTarget { id: number; name: string }
// DeleteFailure 是一次没删成的删除：后端按界面语言给出的说明，和它取消、等待与占用的事实。
interface DeleteFailure { message: string; facts?: LibraryDeletion }

// deletionFacts 读出带着删除事实的那几种拒绝的详情。
function deletionFacts(error: unknown): LibraryDeletion | undefined {
  return refusalDetail(error, 'library_busy') ?? refusalDetail(error, 'library_delete_cancelled') ?? refusalDetail(error, 'library_delete_failed');
}

// deleteLibrary 删掉资料库。删掉了、只是之后的收尾出错（拒绝详情里 deleted 为真）也按删掉兑现：删除已经提交，
// 失效要照发，警告随答复交给调用方。
async function deleteLibrary(id: number, signal: AbortSignal): Promise<LibraryDeletion> {
  try {
    return await sendJSON<LibraryDeletion>('DELETE', `/api/libraries/${id}`, { signal });
  } catch (error) {
    const facts = deletionFacts(error);
    if (facts?.deleted) return facts;
    throw error;
  }
}

export function DeleteLibraryDialog({ library, onClose, onDeleted }: {
  library: LibraryTarget | null;
  onClose: () => void;
  onDeleted: (library: LibraryTarget, warnings: string[]) => void;
}) {
  const { t } = useI18n();
  // 删除目标是弹窗里的选择：换了目标或关掉弹窗，迟到的结果不落地，已经发出的删除照常走完、照样失效。
  const request = useLatestRequest({ scope: library?.id });
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState<DeleteFailure | null>(null);
  useEffect(() => {
    setDeleting(false);
    setFailure(null);
  }, [library?.id]);

  const confirm = () => {
    if (!library) return;
    setDeleting(true);
    setFailure(null);
    void request.write(signal => deleteLibrary(library.id, signal), {
      invalidates: LIBRARIES_CHANGED,
      onSuccess: response => onDeleted(library, response.warnings ?? []),
      onError: error => setFailure({ message: getApiErrorMessage(error, t('layout.toast.deleteFailed')), facts: deletionFacts(error) }),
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
