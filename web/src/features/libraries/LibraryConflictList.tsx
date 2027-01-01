import type { LibraryConflict } from '../../api/generated';
import { useI18n } from '../../i18n/LocaleProvider';

/**
 * LibraryConflictList 逐条说出占着资料库的阅读与运行。删除时多说一句哪些运行不会随本库删除而取消；
 * 保存时只说它们在用这个库。
 */
export function LibraryConflictList({ conflicts, use, libraryId }: { conflicts: LibraryConflict[]; use: 'delete' | 'save'; libraryId?: number }) {
  const { t } = useI18n();
  if (conflicts.length === 0) return null;
  const text = (conflict: LibraryConflict) => {
    const id = conflict.run_id ?? '';
    if (conflict.reason === 'wait_for_reads') return t('libraryConflict.readers');
    if (conflict.reason === 'exclusive_access') return t('libraryConflict.reserved');
    if (conflict.reason === 'wait_for_exit') return t('libraryConflict.finishing', { id });
    if (use === 'save') return t(conflict.status === 'queued' ? 'libraryConflict.queuedRun' : 'libraryConflict.activeRun', { id });
    if (conflict.library_ids?.some(other => other !== libraryId)) return t('libraryDelete.sharedWork', { id });
    if (conflict.scope === 'system') return t('libraryDelete.systemWork', { id });
    if (conflict.reason === 'wait_for_completion') return t('libraryDelete.uncancellable', { id });
    return t(conflict.status === 'queued' ? 'libraryDelete.queuedWork' : 'libraryDelete.localWork', { id });
  };
  return <ul className="mt-2 list-disc pl-4">
    {conflicts.map((conflict, index) => <li key={`${conflict.run_id ?? 0}:${index}`}>{text(conflict)}</li>)}
  </ul>;
}
